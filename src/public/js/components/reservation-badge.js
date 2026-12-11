import { render as reservationBadgeRender } from '/render/reservation-badge.js';

export const reservationBadge = {
  props: { count: Number, interested: Boolean },
  render: reservationBadgeRender
};
