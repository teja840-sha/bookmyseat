export type Seat = {
  id: string;
  section_name: string;
  row_label: string;
  seat_number: number;
  price_minor: number;
  currency: string;
  x: number;
  y: number;
  z: number;
  accessible: number;
  seat_type: string;
  status: "available" | "held" | "sold";
};
