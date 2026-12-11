import { hasBookingAdminSession, verifyGuestToken } from '../middleware/guest.js';

const room = tenant => tenant?.id ?? 'standalone';
let bookings;

export function attachBookingSocket(io, lookupTenant) {
  bookings = io.of('/bookings');
  bookings.use(async (socket, next) => {
    const { slug, token } = socket.handshake.auth || {};
    try {
      const tenant = lookupTenant && typeof slug === 'string' ? await lookupTenant(slug) : null;
      const guest = Boolean(tenant) === Boolean(lookupTenant) && verifyGuestToken(token, tenant);
      if (guest && !hasBookingAdminSession(socket.request.headers.cookie, tenant)) {
        socket.data.room = room(tenant);
        socket.data.expires = guest.expires;
        return next();
      }
    } catch {
      // The HTTP reservation flow remains available if a subscription cannot be opened.
    }
    next(new Error('Session invité indisponible.'));
  });
  bookings.on('connection', socket => {
    socket.join(socket.data.room);
    const timeout = setTimeout(() => socket.disconnect(), Math.max(0, socket.data.expires - Date.now()));
    timeout.unref();
    socket.once('disconnect', () => clearTimeout(timeout));
  });
}

export function notifyBookingChange(tenant, itemId) {
  bookings?.to(room(tenant)).emit('booking:changed', itemId);
}

export function disconnectBookingCatalog(tenant) {
  bookings?.in(room(tenant)).disconnectSockets();
}
