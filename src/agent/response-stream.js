const terminalEvents = new Set(['response.completed', 'response.incomplete', 'response.failed']);
const webEvents = new Set(['response.web_search_call.in_progress', 'response.web_search_call.searching']);

export async function readResponseStream(body, progress) {
  let rest = '';
  let data = [];
  let received = 0;
  for await (const chunk of body.pipeThrough(new TextDecoderStream())) {
    received += chunk.length;
    if (received > 4 * 1024 * 1024) throw new Error('OpenAI stream limit');
    const lines = (rest + chunk).split(/\r?\n/);
    rest = lines.pop();
    for (const line of lines) {
      if (line.startsWith('data:')) data.push(line.slice(5).trimStart());
      if (line || !data.length) continue;

      const payload = data.join('\n');
      data = [];
      if (payload === '[DONE]') continue;
      const event = JSON.parse(payload);
      if (terminalEvents.has(event.type)) return event.response;
      if (event.type === 'error') return { status: 'failed', error: event };
      if (webEvents.has(event.type)) progress('Recherche de produits sur le Web…');
      if (event.type === 'response.output_item.added' && event.item?.type === 'message') progress('Préparation du résultat…');
    }
  }
  throw new Error('OpenAI stream closed without a final response');
}
