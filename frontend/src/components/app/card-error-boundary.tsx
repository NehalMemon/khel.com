"use client"

import { Component, type ReactNode } from "react"
import { AlertTriangle } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"

interface CardErrorBoundaryProps {
  title?: string
  children: ReactNode
}

interface CardErrorBoundaryState {
  hasError: boolean
}

export class CardErrorBoundary extends Component<
  CardErrorBoundaryProps,
  CardErrorBoundaryState
> {
  state: CardErrorBoundaryState = { hasError: false }

  static getDerivedStateFromError(): CardErrorBoundaryState {
    return { hasError: true }
  }

  render() {
    if (this.state.hasError) {
      return (
        <Card className="border-border bg-card text-foreground">
          <CardContent className="flex flex-col items-center justify-center gap-2 py-10 text-center">
            <AlertTriangle className="size-6 text-[#F97316]" />
            <p className="text-sm font-semibold">
              {this.props.title ?? "This section could not be displayed"}
            </p>
            <p className="text-xs text-muted-foreground">
              Other sections remain available. You can retry loading this card.
            </p>
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="mt-2 border-border"
              onClick={() => this.setState({ hasError: false })}
            >
              Retry
            </Button>
          </CardContent>
        </Card>
      )
    }
    return this.props.children
  }
}
