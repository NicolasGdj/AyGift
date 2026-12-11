import { markRaw } from '/vendor/vue.js';
import { catalogSlug } from '../catalog-api.js';
import { maxFeaturedIds } from '../settings.js';
import { loadSocketClient } from '../socket-client.js';

export const bookingLiveMethods = {
  async connectBookingSocket(token) {
    this.disconnectBookingSocket();
    if (!token) return;
    try {
      const io = await loadSocketClient();
      if (token !== this.liveGuestToken || this.bookingSocket) return;
      const socket = markRaw(io('/bookings', { auth: { slug: catalogSlug, token } }));
      this.bookingSocket = socket;
      socket.on('connect', () => this.queueBookingRefresh(null));
      socket.on('booking:changed', id => this.queueBookingRefresh(id));
    } catch {
      // Initial reads and direct reservation changes still use HTTP.
    }
  },
  disconnectBookingSocket() {
    this.bookingSocket?.disconnect();
    this.bookingSocket = null;
    this.bookingUpdates.clear();
  },
  async queueBookingRefresh(id) {
    if (!this.bookingSocket?.connected || (id !== null && !Number.isSafeInteger(id))) return;
    this.bookingUpdates.add(id);
    if (this.bookingRefreshing) return;
    this.bookingRefreshing = true;
    try {
      while (this.bookingUpdates.size) {
        const ids = this.bookingUpdates.has(null) ? null : new Set(this.bookingUpdates);
        this.bookingUpdates.clear();
        await this.refreshBookingItems(ids, this.liveGuestToken);
      }
    } finally {
      this.bookingRefreshing = false;
    }
  },
  async refreshBookingItems(changed, token) {
    if (!token) return;
    const visibleIds = new Set(this.bookingItems().filter(item => item && !item.owned &&
      Number.isSafeInteger(item.id) && !this.pendingInterests[item.id] && (!changed || changed.has(item.id)))
      .map(item => item.id));
    const selected = this.selectedItem;
    const details = this.guestView !== 'avoid' && visibleIds.delete(selected?.id)
      ? this.loadItemReservations(selected, true) : null;
    const ids = [...visibleIds];
    for (let offset = 0; offset < ids.length && token === this.liveGuestToken; offset += maxFeaturedIds) {
      try {
        const items = await this.fetchItemsByIds(ids.slice(offset, offset + maxFeaturedIds));
        if (token !== this.liveGuestToken) return;
        for (const { id, booking_count, user_interested } of items) {
          if (!this.pendingInterests[id] && this.selectedItem?.id !== id) {
            this.applyBookingStatus({ id }, { booking_count, user_interested });
          }
        }
      } catch {
        // A later notification or reconnect can refresh these items again.
      }
    }
    await details;
  }
};
