export type FaqCategoryId = "players" | "owners" | "payments"

export type FaqItem = {
  id: string
  category: FaqCategoryId
  question: string
  answer: string
}

export type FaqCategory = {
  id: FaqCategoryId
  label: string
  description: string
  items: FaqItem[]
}

const PLAYER_ITEMS: FaqItem[] = [
  {
    id: "book-pc-console-court",
    category: "players",
    question: "How do I book a PC, console, or court?",
    answer:
      "Open Discover, search or filter by sport, area, and price, and select a venue. Pick a date, choose an available slot for the PC station, console, or court you want, and confirm. Complete the secure online payment within the hold time and your booking is confirmed instantly. Your booking reference appears on the confirmation page and in My bookings.",
  },
  {
    id: "private-buyout",
    category: "players",
    question: "How does Private Buyout work for groups?",
    answer:
      "Private Buyout lets you reserve an entire room, area, or court for your group during a single booking window. You pay once for the full block, so your group gets exclusive use and no one else can book the same space at the same time. Look for the Private Buyout option on the venue page and review the price and group rules before you pay.",
  },
  {
    id: "pay-online",
    category: "players",
    question: "Do I need to pay online to confirm a booking?",
    answer:
      "Yes. Bookings are confirmed instantly when online payment succeeds through Safepay, our payment gateway. The slot is held for a short time while you complete checkout, and it is released if payment does not finish before the hold expires. All prices are shown in Pakistani Rupees (PKR).",
  },
  {
    id: "venue-cancels",
    category: "players",
    question: "What happens if a venue cancels my booking?",
    answer:
      "If a venue cancels because a PC, console, or court is Out of Service or the venue cannot provide your booking, you will be notified by email and in the app. You can choose a free reschedule to another available slot or a 100% refund of the full amount you paid, including any platform fee.",
  },
  {
    id: "contact-support-player",
    category: "players",
    question: "How do I contact support?",
    answer:
      "Email support@khel.com with your booking reference and a short description of the issue. For urgent problems at a venue, include the venue name and the time of your booking. Our team is based in Karachi, Pakistan.",
  },
]

const OWNER_ITEMS: FaqItem[] = [
  {
    id: "list-venue",
    category: "owners",
    question: "How do I list a gaming zone or a padel or indoor court?",
    answer:
      "Apply through the partner page and submit your venue details: name, location, photos, operating hours, pricing, and the rooms or units you offer. Our team reviews the listing for accuracy and quality. Once approved, your venue goes live and players can book your available slots.",
  },
  {
    id: "rooms-units-courts",
    category: "owners",
    question: "How do Rooms & Units / Courts work?",
    answer:
      "A venue is organized into rooms or areas, and each room holds bookable units such as PC stations, consoles, or courts. You can set prices, time slots, and availability for each unit. For example, a gaming zone can have a Console Room with four console units and a PC Room with ten PC units.",
  },
  {
    id: "private-buyout-double-bookings",
    category: "owners",
    question: "How does Private Buyout prevent double bookings?",
    answer:
      "A Private Buyout blocks the selected room, area, or group of units for the full booking window. The platform holds and confirms the block before taking payment, so overlapping public bookings cannot be created for the same space and time. You see the block in your schedule like any other booking.",
  },
  {
    id: "out-of-service",
    category: "owners",
    question: "How do I mark a PC or court Out of Service without deleting history?",
    answer:
      "Open the unit in your partner dashboard and change its status to Out of Service. The unit is removed from new bookable slots, but its past bookings and records stay intact. If a confirmed upcoming booking is affected, notify the player and khel.com support so we can arrange a reschedule or refund.",
  },
  {
    id: "payouts",
    category: "owners",
    question: "How do payouts work?",
    answer:
      "Online payments are collected by khel.com and each paid booking shows its payout figure in your partner dashboard. Payouts are settled to your registered venue account on the schedule and terms agreed during partner onboarding, using the commission rate that applied when the booking was paid.",
  },
]

const PAYMENT_ITEMS: FaqItem[] = [
  {
    id: "payment-methods",
    category: "payments",
    question: "Which payment methods are supported?",
    answer:
      "Payments are processed through Safepay, our payment gateway, which supports card and other payment methods available at checkout. The options shown to you depend on your bank and wallet. khel.com does not store raw card numbers; your payment details are entered and handled on Safepay's secure checkout.",
  },
  {
    id: "refund-timeline",
    category: "payments",
    question: "How long do refunds take?",
    answer:
      "When a refund is approved, we send it back to your original payment method through Safepay within 5 to 7 business days. Your bank or wallet may take extra time to show the credit. If you do not see the refund after 7 business days from approval, email support@khel.com with your booking reference.",
  },
  {
    id: "rescheduling",
    category: "payments",
    question: "What are the rescheduling rules?",
    answer:
      "Rescheduling depends on the venue's cancellation window, which is shown before checkout and in your booking confirmation. Contact support before that window closes to ask for a new slot. If the venue cancels, you can reschedule to another available slot for free or take a full refund. Private Buyout and group room bookings have stricter notice windows.",
  },
]

export const FAQ_CATEGORIES: FaqCategory[] = [
  {
    id: "players",
    label: "For Players",
    description: "Booking slots, group buyouts, payments, and getting help.",
    items: PLAYER_ITEMS,
  },
  {
    id: "owners",
    label: "For Venue Owners",
    description: "Listing venues, managing rooms and units, and receiving payouts.",
    items: OWNER_ITEMS,
  },
  {
    id: "payments",
    label: "Payments & Cancellations",
    description: "Payment methods, refund timelines, and rescheduling.",
    items: PAYMENT_ITEMS,
  },
]

export const ALL_FAQ_ITEMS: FaqItem[] = FAQ_CATEGORIES.flatMap((category) => category.items)
