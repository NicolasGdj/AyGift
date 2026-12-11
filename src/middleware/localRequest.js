export function isDirectLocalRequest(req) {
  return ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress) &&
    /^(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/i.test(req.get('Host') || '') &&
    !Object.keys(req.headers).some(header => ['forwarded', 'x-real-ip', 'via'].includes(header) || header.startsWith('x-forwarded-'));
}
