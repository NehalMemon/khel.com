"use client"

import Link from "next/link"
import { useSearchParams } from "next/navigation"
import { Suspense, useEffect, useState } from "react"
import { CheckCircle2, LoaderCircle, XCircle } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"

function VerifyContent() {
  const searchParams = useSearchParams()
  const id = searchParams.get("id")
  const token = searchParams.get("token")
  const [state, setState] = useState<{
    status: "loading" | "success" | "error"
    message: string
    venueName?: string
  }>(() =>
    !id || !token
      ? { status: "error", message: "Invalid or incomplete verification link." }
      : { status: "loading", message: "Verifying your email address..." },
  )

  useEffect(() => {
    if (!id || !token) return
    let active = true
    fetch(`/api/partner/apply/verify?id=${encodeURIComponent(id)}&token=${encodeURIComponent(token)}`)
      .then(async (res) => {
        const data = (await res.json()) as {
          verified?: boolean
          venueName?: string
          error?: string
        }
        if (!active) return
        if (!res.ok || !data.verified) {
          setState({
            status: "error",
            message: data.error || "Verification link is invalid or has expired.",
          })
          return
        }
        setState({
          status: "success",
          venueName: data.venueName,
          message:
            "Your email is verified and your application has been submitted to our review team. We will notify you once it is reviewed.",
        })
      })
      .catch(() => {
        if (!active) return
        setState({ status: "error", message: "Could not verify your email right now." })
      })
    return () => {
      active = false
    }
  }, [id, token])

  return (
    <div className="mx-auto max-w-lg px-4 py-16">
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            {state.status === "loading" ? (
              <LoaderCircle className="size-5 animate-spin text-primary" />
            ) : state.status === "success" ? (
              <CheckCircle2 className="size-5 text-success" />
            ) : (
              <XCircle className="size-5 text-destructive" />
            )}
            {state.status === "loading"
              ? "Verifying Email"
              : state.status === "success"
                ? "Email Verified!"
                : "Verification Failed"}
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4 text-sm text-muted-foreground">
          {state.venueName ? (
            <p className="font-medium text-foreground">Venue: {state.venueName}</p>
          ) : null}
          <p>{state.message}</p>
          <div className="flex flex-wrap gap-2 pt-2">
            <Button asChild variant="outline">
              <Link href="/">Back to Home</Link>
            </Button>
            {state.status === "error" ? (
              <Button asChild className="bg-primary text-primary-foreground hover:bg-primary/90">
                <Link href="/partner/apply">Return to Application</Link>
              </Button>
            ) : null}
          </div>
        </CardContent>
      </Card>
    </div>
  )
}

export default function PartnerVerifyPage() {
  return (
    <Suspense fallback={<div className="p-12 text-center text-sm">Verifying...</div>}>
      <VerifyContent />
    </Suspense>
  )
}
