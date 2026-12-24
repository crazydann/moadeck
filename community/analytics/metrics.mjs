// node community/analytics/metrics.mjs --as-of 2026-06-01T00:00:00Z [events.ndjson]
// 파일을 생략하면 표준 입력에서 한 줄에 한 이벤트씩 읽는다. 원본 데이터는 출력하지 않는다.
import { createReadStream } from 'node:fs';
import { createInterface } from 'node:readline';
import { calculateMetrics } from './cohorts.mjs';

export { calculateMetrics };

async function* readEvents(file) {
  const input = file && file !== '-' ? createReadStream(file) : process.stdin;
  for await (const line of createInterface({ input, crlfDelay: Infinity })) {
    if (line.trim()) yield JSON.parse(line);
  }
}

if (import.meta.main) {
  const [flag, asOf, file, extra] = process.argv.slice(2);
  if (flag !== '--as-of' || !asOf || extra !== undefined) {
    console.error(
      '사용법: node community/analytics/metrics.mjs --as-of 2026-06-01T00:00:00Z [events.ndjson]',
    );
    process.exitCode = 1;
  } else {
    try {
      console.log(JSON.stringify(await calculateMetrics(readEvents(file), asOf), null, 2));
    } catch {
      console.error('집계하지 못했습니다. 기준 시각과 NDJSON 파일을 확인하세요.');
      process.exitCode = 1;
    }
  }
}
