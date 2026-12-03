import ShowBooking from "../../ui/show-booking";

export default async function ShowPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  return <ShowBooking slug={slug} />;
}
