import { DurableObject } from 'cloudflare:workers';
import { Buffer } from 'node:buffer';
import { api, errorResponse } from './api.js';
import { rateLimiter } from './auth.js';
import { schema } from './schema.js';

// Both SQLite drivers execute bound statements synchronously. Cloudflare
// returns a cursor and uses ArrayBuffer for blobs instead of Node's Uint8Array.
function database(sql) {
  return {
    prepare(statement) {
      const exec = (...args) => sql.exec(statement, ...args);
      return {
        run: exec,
        all: (...args) => exec(...args).toArray(),
        get(...args) {
          const row = exec(...args).toArray()[0];
          if (row) {
            for (const [key, value] of Object.entries(row)) {
              if (value instanceof ArrayBuffer) row[key] = Buffer.from(value);
            }
          }
          return row;
        },
      };
    },
  };
}

export class Community extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    ctx.storage.transactionSync(() => ctx.storage.sql.exec(schema));
    this.db = database(ctx.storage.sql);
    this.limit = rateLimiter();
  }

  async fetch(request) {
    const url = new URL(request.url);
    try {
      return await api(
        this.db,
        this.limit,
        {
          method: request.method,
          headers: { ...Object.fromEntries(request.headers), host: url.host },
          secure: url.protocol === 'https:',
          clientIP: request.headers.get('CF-Connecting-IP') || 'local',
          body: request.body,
        },
        url,
      );
    } catch (err) {
      return errorResponse(err);
    }
  }
}

export default {
  fetch(request, env) {
    // All community members share a single persistent SQLite database.
    const id = env.COMMUNITY.idFromName('moadeck');
    return env.COMMUNITY.get(id).fetch(request);
  },
};
