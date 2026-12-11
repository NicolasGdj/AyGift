import { randomUUID } from 'node:crypto';

export function createAgentLogger(redact, model, allowTrace) {
  const exchangeId = randomUUID();
  const modelName = redact(model);
  const log = (event, details) => {
    console.info('[AyGift Agent]', JSON.stringify({ exchangeId, event, model: modelName, ...details }));
  };
  const trace = allowTrace && process.env.NODE_ENV === 'development'
    ? (direction, round, payload, status) => {
      const heading = `${modelName} · échange ${exchangeId.slice(0, 8)} · appel ${round} · ${direction}`;
      const http = status === undefined ? '' : ` (HTTP ${status})`;
      const json = JSON.stringify(payload, (property, value) => {
        if (property === 'encrypted_content') return '[masqué]';
        return redact(value);
      }, 2);
      console.log('[AyGift Agent]', heading + http + '\n', json);
    }
    : null;
  return { log, trace };
}
