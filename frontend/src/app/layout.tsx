import type { Metadata, Viewport } from "next"
import "./globals.css"
import { AuthProvider } from "@/components/auth/auth-provider"
import { QueryProvider } from "@/components/app/query-provider"
import { NotificationProvider } from "@/components/app/notification-provider"
import { APP_NAME, APP_TAGLINE } from "@/lib/utils"

export const metadata: Metadata = {
  title: {
    default: `${APP_NAME} — ${APP_TAGLINE}`,
    template: `%s — ${APP_NAME}`,
  },
  description: "Discover and book indoor sports venues across Karachi.",
}

export const viewport: Viewport = {
  themeColor: "#121212",
  colorScheme: "dark",
}

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className="dark" suppressHydrationWarning>
      <body className="min-h-screen bg-background text-foreground" suppressHydrationWarning>
        <QueryProvider>
          <AuthProvider>
            <NotificationProvider>{children}</NotificationProvider>
          </AuthProvider>
        </QueryProvider>
      </body>
    </html>
  )
}
