export type DeliveryStatus =
  'PENDING' | 'ASSIGNED' | 'SHIPPED' | 'DELIVERED' | 'CANCELLED';

export const DEFAULT_DELIVERY_COUNTRY = 'CO';

export type DeliveryData = {
  recipientName: string;
  phoneNumber: string;
  addressLine1: string;
  city: string;
  region: string;
  /** ISO 3166-1 alpha-2, 'CO' by default. */
  country: string;
  postalCode?: string;
};

export type Delivery = DeliveryData & { id: string; status: DeliveryStatus };
