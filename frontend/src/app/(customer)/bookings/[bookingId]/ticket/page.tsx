import { DigitalTicketPage } from "@/components/booking/digital-ticket-page"

export default async function BookingTicketRoute({
  params,
}: {
  params: Promise<{ bookingId: string }>
}) {
  const { bookingId } = await params
  return <DigitalTicketPage bookingId={bookingId} />
}
