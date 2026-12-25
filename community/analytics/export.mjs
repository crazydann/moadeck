import { base, database, dayNumber, dayMs, korea, names } from './daily.mjs';

export function eventsFor(day, rows) {
  const prefix = database + '/dailyCounts/' + day + '/metrics/';
  const date = new Date(day * dayMs).toISOString().slice(0,10);
  const events = [];
  const seen = new Set();
  for (const {document} of rows) {
    if (!document?.name?.startsWith(prefix)) continue;
    const metric = document.name.slice(prefix.length);
    const count = Number(document.fields?.total?.integerValue);
    if (!names.has(metric) || !Number.isSafeInteger(count) || count < 20 || seen.has(metric)) continue;
    seen.add(metric);
    events.push({
      event_type: 'MoaDeck Daily Count', device_id: 'moadeck-daily-aggregate',
      insert_id: 'md-' + day + '-' + metric, time: day * dayMs - korea + dayMs / 2,
      session_id: -1, event_properties: {date, metric, count},
    });
  }
  return events;
}

export async function sendDay(day, key, request = fetch) {
  if (!key || !Number.isInteger(day) || day >= dayNumber() || day < dayNumber()-6)
    throw Error('Check AMPLITUDE_API_KEY and completed KST day');
  const post = async (url, body) => {
    const response = await request(url, {
      method:'POST', redirect:'error', headers:{'Content-Type':'application/json'},
      signal:AbortSignal.timeout(30000), body:JSON.stringify(body),
    });
    if (!response.ok) throw Error(new URL(url).hostname + ' HTTP ' + response.status);
    return response.json();
  };
  const rows = await post(base + '/dailyCounts/' + day + ':runQuery', {structuredQuery:{
    from:[{collectionId:'metrics'}], limit:200,
    where:{fieldFilter:{field:{fieldPath:'total'},op:'GREATER_THAN_OR_EQUAL',value:{integerValue:'20'}}},
  }});
  const events = eventsFor(day, rows);
  if (events.length) {
    const result = await post('https://api2.amplitude.com/2/httpapi', {api_key:key, events});
    if (result.events_ingested !== events.length) throw Error('Incomplete Amplitude ingestion');
  }
  return events.length;
}

if (import.meta.main) {
  if (!process.env.AMPLITUDE_API_KEY) {
    console.log('::error::Missing repository secret AMPLITUDE_API_KEY');
    process.exit(1);
  }
  const day = dayNumber() - Number(process.env.DAYS_AGO || 1);
  try {
    console.log('Daily metrics accepted:', await sendDay(day, process.env.AMPLITUDE_API_KEY));
  } catch (error) {
    const safe = /^(firestore.googleapis.com|api2.amplitude.com) HTTP [0-9]+$/.test(error.message);
    console.log('::error::' + (safe ? error.message : 'Daily export failed, check day and service status'));
    process.exitCode = 1;
  }
}
