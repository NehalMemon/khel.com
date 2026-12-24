"use client"

import { useMemo, useState } from "react"
import Link from "next/link"
import { HelpCircle, Search, X } from "lucide-react"
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { ALL_FAQ_ITEMS, FAQ_CATEGORIES, type FaqItem } from "@/lib/faq"

type FaqRow = {
  item: FaqItem
  categoryLabel?: string
}

function FaqList({ rows, defaultValue }: { rows: FaqRow[]; defaultValue?: string[] }) {
  return (
    <Accordion type="multiple" defaultValue={defaultValue} className="w-full">
      {rows.map(({ item, categoryLabel }) => (
        <AccordionItem key={item.id} value={item.id} className="border-border/70">
          <AccordionTrigger>
            <span className="flex min-w-0 flex-col gap-1">
              {categoryLabel ? (
                <span className="text-[11px] font-semibold tracking-[0.12em] text-primary uppercase">
                  {categoryLabel}
                </span>
              ) : null}
              <span>{item.question}</span>
            </span>
          </AccordionTrigger>
          <AccordionContent>{item.answer}</AccordionContent>
        </AccordionItem>
      ))}
    </Accordion>
  )
}

export function FaqContent() {
  const [query, setQuery] = useState("")
  const normalizedQuery = query.trim().toLowerCase()
  const isSearching = normalizedQuery.length > 0

  const matches = useMemo<FaqRow[]>(() => {
    if (!normalizedQuery) return []
    return FAQ_CATEGORIES.flatMap((category) =>
      category.items
        .filter((item) =>
          `${item.question} ${item.answer}`.toLowerCase().includes(normalizedQuery)
        )
        .map((item) => ({ item, categoryLabel: category.label }))
    )
  }, [normalizedQuery])

  return (
    <main className="mx-auto w-full max-w-5xl px-4 py-8 sm:px-6 sm:py-10 lg:px-8">
      <header>
        <Badge
          variant="outline"
          className="h-6 border-primary/25 bg-primary/8 px-2.5 text-[11px] font-semibold tracking-[0.14em] text-primary uppercase"
        >
          Help centre
        </Badge>
        <h1 className="mt-3 text-3xl font-black tracking-[-0.04em] sm:text-4xl">
          Frequently Asked Questions
        </h1>
        <p className="mt-3 max-w-2xl text-sm leading-relaxed text-muted-foreground sm:text-base">
          Quick answers about booking venues, listing your venue, payments, and refunds on khel.com.
        </p>
      </header>

      <div className="relative mt-6 max-w-xl">
        <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Search questions, e.g. refunds or buyouts"
          aria-label="Search frequently asked questions"
          className="h-11 border-border bg-card pr-10 pl-10 text-sm focus-visible:border-primary focus-visible:ring-primary/25"
        />
        {query ? (
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label="Clear search"
            onClick={() => setQuery("")}
            className="absolute top-1/2 right-1.5 -translate-y-1/2 text-muted-foreground hover:bg-primary/8 hover:text-primary"
          >
            <X />
          </Button>
        ) : null}
      </div>

      {isSearching ? (
        <section aria-label="Search results" className="mt-5">
          <p className="mb-3 text-sm text-muted-foreground">
            {matches.length === 0
              ? `No questions match “${query.trim()}”.`
              : `${matches.length} ${matches.length === 1 ? "question" : "questions"} found for “${query.trim()}”.`}
          </p>
          {matches.length === 0 ? (
            <Card className="items-center gap-2 p-8 text-center">
              <span className="flex size-10 items-center justify-center rounded-full bg-primary/10 text-primary">
                <HelpCircle className="size-5" />
              </span>
              <p className="text-base font-semibold text-foreground">No matching questions</p>
              <p className="max-w-md text-sm text-muted-foreground">
                Try a different word, browse the categories below, or email{" "}
                <a href="mailto:support@khel.com" className="font-medium text-primary hover:underline">
                  support@khel.com
                </a>
                .
              </p>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setQuery("")}
                className="mt-1 border-primary/30 text-primary hover:bg-primary/8 hover:text-primary"
              >
                Clear search
              </Button>
            </Card>
          ) : (
            <Card className="gap-0 px-4 py-1 sm:px-5">
              <FaqList rows={matches} />
            </Card>
          )}
        </section>
      ) : (
        <Tabs defaultValue="players" className="mt-5 gap-4">
          <div className="-mx-1 overflow-x-auto px-1 pb-1 no-scrollbar">
            <TabsList>
              {FAQ_CATEGORIES.map((category) => (
                <TabsTrigger
                  key={category.id}
                  value={category.id}
                  className="flex-none px-3 data-active:text-primary dark:data-active:text-primary"
                >
                  {category.label}
                </TabsTrigger>
              ))}
            </TabsList>
          </div>
          {FAQ_CATEGORIES.map((category) => (
            <TabsContent key={category.id} value={category.id} className="space-y-3">
              <p className="text-sm text-muted-foreground">{category.description}</p>
              <Card className="gap-0 px-4 py-1 sm:px-5">
                <FaqList
                  rows={category.items.map((item) => ({ item }))}
                  defaultValue={[category.items[0].id]}
                />
              </Card>
            </TabsContent>
          ))}
        </Tabs>
      )}

      <Card className="mt-8 flex flex-col gap-3 border-primary/20 bg-primary/5 p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5">
        <div className="min-w-0">
          <p className="text-sm font-semibold text-foreground">Still need help?</p>
          <p className="mt-0.5 text-sm text-muted-foreground">
            Email{" "}
            <a href="mailto:support@khel.com" className="font-medium text-primary hover:underline">
              support@khel.com
            </a>{" "}
            with your booking reference and we will get back to you.
          </p>
        </div>
        <Button
          variant="outline"
          size="sm"
          asChild
          className="shrink-0 border-primary/30 bg-card text-primary hover:bg-primary/8 hover:text-primary"
        >
          <a href="mailto:support@khel.com">Contact support</a>
        </Button>
      </Card>

      <div className="mt-6 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-muted-foreground">
        <span>{ALL_FAQ_ITEMS.length} answers in total</span>
        <span aria-hidden="true" className="text-border">•</span>
        <Link href="/terms" className="hover:text-primary hover:underline">
          Terms of Service
        </Link>
        <Link href="/privacy" className="hover:text-primary hover:underline">
          Privacy Policy
        </Link>
        <Link href="/refund-policy" className="hover:text-primary hover:underline">
          Cancellation &amp; Refund Policy
        </Link>
      </div>
    </main>
  )
}
