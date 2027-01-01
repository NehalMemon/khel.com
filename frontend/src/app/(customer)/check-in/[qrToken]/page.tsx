import { SelfCheckInPage } from "@/components/booking/self-check-in-page"

export default async function SelfCheckInRoute({
  params,
}: {
  params: Promise<{ qrToken: string }>
}) {
  const { qrToken } = await params
  return <SelfCheckInPage qrToken={qrToken} />
}
