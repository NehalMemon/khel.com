"use client"

import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from "react"
import Link from "next/link"
import {
  ArrowLeft,
  ArrowRight,
  Building2,
  Check,
  CheckCircle2,
  Gamepad2,
  ImagePlus,
  Layers,
  LoaderCircle,
  MapPin,
  ShieldCheck,
  Trophy,
  User,
  X,
} from "lucide-react"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { ErrorAlert } from "@/components/app/error-alert"
import { Notice } from "@/components/app/notice"
import { useAuth } from "@/components/auth/auth-provider"
import { VenueMapPicker } from "@/components/partner/venue-map-picker"
import { useSubmitVenueApplicationMutation } from "@/hooks/use-applications"
import { normalizeError, type AppError } from "@/lib/errors"
import { uploadApplicationVerificationImage } from "@/lib/queries/applications"
import {
  cn,
  getErrorMessage,
} from "@/lib/utils"

type WizardStep = 1 | 2 | 3

type WizardFormState = {
  step: WizardStep
  applicantName: string
  email: string
  phone: string
  businessWhatsapp: string
  venueName: string
  primaryCategory: string
  description: string
  multiBranchPlanned: boolean
  city: string
  venueAddress: string
  latitude: number | null
  longitude: number | null
  verificationImages: string[]
}

type FieldKey =
  | "applicantName"
  | "email"
  | "phone"
  | "businessWhatsapp"
  | "venueName"
  | "primaryCategory"
  | "description"
  | "city"
  | "venueAddress"
  | "verificationImages"

type FieldErrors = Partial<Record<FieldKey, string>>

const DRAFT_STORAGE_KEY = "khel_partner_application_draft_v1"
const MULTI_BRANCH_INTENT_KEY = "khel:partner-multi-branch-intent"
const MIN_DESCRIPTION_LENGTH = 20
const MAX_DESCRIPTION_LENGTH = 500
const MIN_VERIFICATION_IMAGES = 0
const MAX_VERIFICATION_IMAGES = 5

const INITIAL_STATE: WizardFormState = {
  step: 1,
  applicantName: "",
  email: "",
  phone: "",
  businessWhatsapp: "",
  venueName: "",
  primaryCategory: "",
  description: "",
  multiBranchPlanned: false,
  city: "",
  venueAddress: "",
  latitude: 24.8607,
  longitude: 67.0011,
  verificationImages: [],
}

const STEPS: ReadonlyArray<{ step: WizardStep; title: string; subtitle: string; icon: typeof User }> = [
  { step: 1, title: "Brand Contact", subtitle: "Official details", icon: User },
  { step: 2, title: "Primary Branch", subtitle: "Sport & summary", icon: Building2 },
  { step: 3, title: "Location & Media", subtitle: "Address & optional proof", icon: MapPin },
]

const CATEGORY_OPTIONS: ReadonlyArray<{
  value: string
  label: string
  hint: string
  icon: typeof Trophy
}> = [
  { value: "Futsal / Football", label: "Futsal / Football", hint: "Turf pitches & arenas", icon: Trophy },
  { value: "Cricket", label: "Cricket", hint: "Indoor nets & box cricket", icon: Trophy },
  { value: "Padel / Tennis", label: "Padel / Tennis", hint: "Enclosed & clay courts", icon: Layers },
  { value: "Gaming Zone / Esports", label: "Gaming Zone / Esports", hint: "PCs, consoles & VIP rooms", icon: Gamepad2 },
  { value: "Badminton", label: "Badminton", hint: "Wooden & synthetic courts", icon: Layers },
  { value: "Multi-Sport", label: "Multi-Sport", hint: "Combined indoor facilities", icon: Building2 },
]

const PAKISTAN_CITIES = [
  "Karachi",
  "Lahore",
  "Islamabad",
  "Rawalpindi",
  "Faisalabad",
  "Multan",
  "Peshawar",
  "Quetta",
  "Sialkot",
  "Hyderabad",
  "Gujranwala",
  "Abbottabad",
] as const

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

function validateStageFields(stage: WizardStep, state: WizardFormState): FieldErrors {
  const errors: FieldErrors = {}

  if (stage === 1) {
    if (!EMAIL_PATTERN.test(state.email.trim())) {
      errors.email = "Enter a valid official business email address."
    }
    if (state.phone.trim().replace(/\D/g, "").length < 7) {
      errors.phone = "Enter a valid official business phone (e.g. 021-3456789 or 0300-1234567)."
    }
    return errors
  }

  if (stage === 2) {
    if (state.venueName.trim().length < 3) {
      errors.venueName = "Enter your venue name (at least 3 characters)."
    }
    if (!state.primaryCategory.trim()) {
      errors.primaryCategory = "Select the primary category for your venue."
    }
    const descLen = state.description.trim().length
    if (descLen < MIN_DESCRIPTION_LENGTH || descLen > MAX_DESCRIPTION_LENGTH) {
      errors.description = `Describe your facilities in ${MIN_DESCRIPTION_LENGTH}–${MAX_DESCRIPTION_LENGTH} characters.`
    }
    return errors
  }

  if (!state.city.trim()) {
    errors.city = "Select the city where your venue is located."
  }
  if (state.venueAddress.trim().length < 5) {
    errors.venueAddress = "Enter the complete street and area address for your primary branch."
  }
  if (MIN_VERIFICATION_IMAGES > 0 && state.verificationImages.length < MIN_VERIFICATION_IMAGES) {
    errors.verificationImages = "Upload at least 1 photo of your venue exterior or courts."
  }
  return errors
}

function loadSavedDraft(): WizardFormState | null {
  try {
    const saved = window.sessionStorage.getItem(DRAFT_STORAGE_KEY)
    if (!saved) return null
    const parsed = JSON.parse(saved) as Partial<WizardFormState>
    const step: WizardStep =
      parsed.step === 1 || parsed.step === 2 || parsed.step === 3 ? parsed.step : 1
    return {
      step,
      applicantName: typeof parsed.applicantName === "string" ? parsed.applicantName : "",
      email: typeof parsed.email === "string" ? parsed.email : "",
      phone: typeof parsed.phone === "string" ? parsed.phone : "",
      businessWhatsapp: typeof parsed.businessWhatsapp === "string" ? parsed.businessWhatsapp : "",
      venueName: typeof parsed.venueName === "string" ? parsed.venueName : "",
      primaryCategory: typeof parsed.primaryCategory === "string" ? parsed.primaryCategory : "",
      description: typeof parsed.description === "string" ? parsed.description : "",
      multiBranchPlanned: parsed.multiBranchPlanned === true,
      city: typeof parsed.city === "string" ? parsed.city : "",
      venueAddress: typeof parsed.venueAddress === "string" ? parsed.venueAddress : "",
      latitude: typeof parsed.latitude === "number" ? parsed.latitude : 24.8607,
      longitude: typeof parsed.longitude === "number" ? parsed.longitude : 67.0011,
      verificationImages: Array.isArray(parsed.verificationImages)
        ? parsed.verificationImages.filter((u): u is string => typeof u === "string" && u.length > 0)
        : [],
    }
  } catch {
    return null
  }
}

export function VenueApplicationForm() {
  const { user } = useAuth()
  const [form, setForm] = useState<WizardFormState>(INITIAL_STATE)
  const [companyFax, setCompanyFax] = useState("")
  const [mountedAt] = useState(() => Date.now())
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({})
  const [submitError, setSubmitError] = useState<AppError | null>(null)
  const [uploadStatus, setUploadStatus] = useState<{ current: number; total: number } | null>(null)
  const [uploadError, setUploadError] = useState<string | null>(null)
  const [submittedVenueName, setSubmittedVenueName] = useState<string | null>(null)
  const [submittedMultiBranch, setSubmittedMultiBranch] = useState(false)

  const hydratedRef = useRef(false)
  const submittingRef = useRef(false)
  const fileInputRef = useRef<HTMLInputElement | null>(null)

  const mutation = useSubmitVenueApplicationMutation()
  const isUploading = uploadStatus !== null
  const isSubmitting = mutation.isPending

  // Restore draft from sessionStorage asynchronously after hydration so SSR matches client HTML.
  useEffect(() => {
    let active = true
    void Promise.resolve().then(() => {
      if (!active) return
      const draft = loadSavedDraft()
      hydratedRef.current = true
      if (draft) {
        setForm(draft)
      }
    })
    return () => {
      active = false
    }
  }, [])

  // Persist wizard progress to sessionStorage while active.
  useEffect(() => {
    if (!hydratedRef.current || submittedVenueName !== null) return
    try {
      window.sessionStorage.setItem(DRAFT_STORAGE_KEY, JSON.stringify(form))
    } catch {
      // Ignore storage quota / private mode failures.
    }
  }, [form, submittedVenueName])

  function updateField<K extends keyof WizardFormState>(key: K, value: WizardFormState[K]) {
    setForm((current) => ({ ...current, [key]: value }))
    setSubmitError(null)
    if (key in fieldErrors) {
      setFieldErrors((current) => {
        const next = { ...current }
        delete next[key as FieldKey]
        return next
      })
    }
  }

  function validateSingleField(stage: WizardStep, key: FieldKey, nextState: WizardFormState) {
    const errors = validateStageFields(stage, nextState)
    setFieldErrors((current) => {
      const next = { ...current }
      if (errors[key]) next[key] = errors[key]
      else delete next[key]
      return next
    })
  }

  function handleNext() {
    setSubmitError(null)
    const errors = validateStageFields(form.step, form)
    if (Object.keys(errors).length > 0) {
      setFieldErrors((current) => ({ ...current, ...errors }))
      return
    }
    setForm((current) => ({
      ...current,
      step: current.step === 1 ? 2 : 3,
    }))
  }

  function handleBack() {
    setSubmitError(null)
    setFieldErrors({})
    setForm((current) => ({
      ...current,
      step: current.step === 3 ? 2 : 1,
    }))
  }

  function jumpToStep(target: WizardStep) {
    if (target >= form.step || isSubmitting || isUploading) return
    setSubmitError(null)
    setFieldErrors({})
    setForm((current) => ({ ...current, step: target }))
  }

  async function handleFiles(event: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(event.target.files ?? [])
    event.target.value = ""
    if (files.length === 0) return

    setUploadError(null)
    const remainingSlots = MAX_VERIFICATION_IMAGES - form.verificationImages.length
    if (remainingSlots <= 0) {
      setUploadError(`Maximum ${MAX_VERIFICATION_IMAGES} verification photos allowed.`)
      return
    }

    const batch = files.slice(0, remainingSlots)
    const uploaded: string[] = []

    try {
      for (let index = 0; index < batch.length; index++) {
        setUploadStatus({ current: index + 1, total: batch.length })
        const result = await uploadApplicationVerificationImage(batch[index])
        uploaded.push(result.secure_url)
      }
    } catch (caught) {
      setUploadError(getErrorMessage(caught))
    } finally {
      if (uploaded.length > 0) {
        setForm((current) => ({
          ...current,
          verificationImages: [...current.verificationImages, ...uploaded],
        }))
        setFieldErrors((current) => {
          const next = { ...current }
          delete next.verificationImages
          return next
        })
      }
      setUploadStatus(null)
    }
  }

  function removeImage(index: number) {
    setForm((current) => ({
      ...current,
      verificationImages: current.verificationImages.filter((_, idx) => idx !== index),
    }))
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()

    if (form.step < 3) {
      handleNext()
      return
    }

    if (submittingRef.current || isSubmitting || isUploading) return

    setSubmitError(null)

    for (const stage of [1, 2, 3] as const) {
      const stageErrors = validateStageFields(stage, form)
      if (Object.keys(stageErrors).length > 0) {
        setFieldErrors(stageErrors)
        setForm((current) => ({ ...current, step: stage }))
        return
      }
    }

    submittingRef.current = true
    try {
      const submittedName = form.venueName.trim()
      const res = await fetch("/api/partner/applications", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          applicant_name: form.applicantName.trim() || submittedName,
          applicant_user_id: user?.id ?? null,
          applicant_email: (user?.email ?? form.email).trim(),
          business_email: form.email.trim(),
          business_phone: form.phone.trim(),
          email: form.email.trim(),
          phone: form.phone.trim(),
          business_whatsapp: form.businessWhatsapp.trim() || null,
          cnic: null,
          venue_name: submittedName,
          primary_category: form.primaryCategory.trim(),
          description: form.description.trim(),
          city: form.city.trim(),
          venue_address: form.venueAddress.trim(),
          latitude: form.latitude,
          longitude: form.longitude,
          verification_images: form.verificationImages,
          company_fax: companyFax,
          submitted_after_ms: Date.now() - mountedAt,
        }),
      })
      const payload = (await res.json()) as { error?: string }
      if (!res.ok) {
        throw new Error(payload.error || "Could not submit application.")
      }
      try {
        window.sessionStorage.removeItem(DRAFT_STORAGE_KEY)
        if (form.multiBranchPlanned) {
          window.localStorage.setItem(MULTI_BRANCH_INTENT_KEY, "true")
        } else {
          window.localStorage.removeItem(MULTI_BRANCH_INTENT_KEY)
        }
      } catch {
        // Ignore storage errors on clear.
      }
      setSubmittedMultiBranch(form.multiBranchPlanned)
      setSubmittedVenueName(submittedName)
    } catch (caught) {
      setSubmitError(
        normalizeError(caught, {
          source: "fetch",
          operation: "submit_partner_application",
        }),
      )
    } finally {
      submittingRef.current = false
    }
  }

  if (submittedVenueName !== null) {
    return (
      <div className="grid gap-5 py-2 text-center">
        <div className="mx-auto flex size-14 items-center justify-center rounded-2xl bg-accent text-accent-foreground shadow-sm">
          <CheckCircle2 className="size-7" />
        </div>
        <div className="grid gap-2">
          <p className="text-xs font-bold uppercase tracking-[0.18em] text-primary">
            Application Submitted
          </p>
          <h2 className="text-2xl font-black tracking-tight text-foreground">
            {submittedVenueName} is under review
          </h2>
          <p className="text-sm leading-6 text-muted-foreground">
            Thank you for applying to partner with khel.com. Verification typically takes{" "}
            <span className="font-semibold text-foreground">24–48 hours</span>. Once approved, we
            will send your partner portal invitation link to{" "}
            <span className="font-medium text-foreground">{form.email}</span>.
          </p>
        </div>

        {submittedMultiBranch ? (
          <div className="rounded-xl border border-[#a21c78]/25 bg-[#a21c78]/[0.06] px-4 py-3 text-left text-xs text-foreground">
            <p className="font-semibold text-[#a21c78] dark:text-[#F0ABDC]">
              Adding additional branches is easy after approval
            </p>
            <p className="mt-1 text-muted-foreground">
              You only needed your primary branch to apply. Once your partner portal unlocks, open{" "}
              <strong className="text-foreground">Venues &amp; Branches → + Add Branch</strong>{" "}
              (or use the branch switcher) to create Draft branches with their own timings, layouts,
              and media.
            </p>
          </div>
        ) : null}
        <div className="grid gap-2.5 pt-2 sm:grid-cols-2">
          <Button asChild size="lg">
            <Link href="/">Back to home</Link>
          </Button>
          <Button variant="outline" size="lg" asChild>
            <Link href="/partner">Partner overview</Link>
          </Button>
        </div>
      </div>
    )
  }

  const descriptionLength = form.description.trim().length

  return (
    <form className="grid gap-6" onSubmit={handleSubmit} noValidate>
      {/* 3-Stage Progress Stepper */}
      <div className="grid gap-3">
        <div className="flex items-center justify-between text-xs font-medium text-muted-foreground">
          <span>Step {form.step} of 3</span>
          <span>{STEPS[form.step - 1].title}</span>
        </div>
        <div className="h-1.5 w-full overflow-hidden rounded-full bg-primary-soft">
          <div
            className="h-full rounded-full bg-primary transition-all duration-300"
            style={{ width: `${(form.step / 3) * 100}%` }}
          />
        </div>
        <nav aria-label="Registration stages" className="grid grid-cols-3 gap-2">
          {STEPS.map((item) => {
            const Icon = item.icon
            const active = form.step === item.step
            const completed = form.step > item.step
            return (
              <button
                key={item.step}
                type="button"
                onClick={() => jumpToStep(item.step)}
                disabled={!completed}
                aria-current={active ? "step" : undefined}
                className={cn(
                  "flex items-center gap-2 rounded-xl border px-3 py-2.5 text-left transition-all",
                  active
                    ? "border-primary bg-primary/8 text-foreground shadow-xs"
                    : completed
                      ? "cursor-pointer border-emerald-500/40 bg-[#10B981]/10 text-[#10B981] hover:bg-emerald-500/15 dark:text-emerald-400"
                      : "cursor-default border-border bg-muted/30 text-muted-foreground",
                )}
              >
                <span
                  className={cn(
                    "flex size-6 shrink-0 items-center justify-center rounded-full text-xs font-bold",
                    active
                      ? "bg-primary text-primary-foreground"
                      : completed
                        ? "bg-[#10B981] text-white"
                        : "bg-muted text-muted-foreground",
                  )}
                >
                  {completed ? <Check className="size-3.5" /> : <Icon className="size-3.5" />}
                </span>
                <span className="min-w-0">
                  <span className="block truncate text-xs font-semibold">
                    {item.step}. {item.title}
                  </span>
                  <span className="hidden truncate text-[11px] opacity-75 sm:block">
                    {item.subtitle}
                  </span>
                </span>
              </button>
            )
          })}
        </nav>
      </div>

      {submitError ? (
        <ErrorAlert
          error={submitError}
          title="Could not submit application"
          operation={submitError.operation}
          onDismiss={() => setSubmitError(null)}
        />
      ) : null}

      {/* Stage 1: Owner Identity */}
      {form.step === 1 ? (
        <div className="grid gap-4">
          <input
            type="text"
            name="company_fax"
            tabIndex={-1}
            aria-hidden="true"
            autoComplete="off"
            value={companyFax}
            onChange={(e) => setCompanyFax(e.target.value)}
            className="pointer-events-none absolute -left-[9999px] h-0 w-0 opacity-0"
          />
          <div className="grid gap-2">
            <Label htmlFor="applicantName">Business / Brand Contact Name (optional)</Label>
            <Input
              id="applicantName"
              autoComplete="organization"
              placeholder="e.g. Front Desk / Booking Manager"
              value={form.applicantName}
              onChange={(event) => updateField("applicantName", event.target.value)}
              className="h-11 bg-primary-soft border border-border text-foreground"
            />
          </div>

          <div className="grid gap-2">
            <Label htmlFor="email">Official Business Email</Label>
            <Input
              id="email"
              type="email"
              autoComplete="email"
              placeholder="bookings@yourvenue.pk"
              value={form.email}
              onChange={(event) => updateField("email", event.target.value)}
              onBlur={() => validateSingleField(1, "email", form)}
              aria-invalid={Boolean(fieldErrors.email)}
              aria-describedby={fieldErrors.email ? "email-error" : undefined}
              className="h-11 bg-primary-soft border border-border text-foreground"
            />
            {fieldErrors.email ? (
              <p id="email-error" className="text-xs text-[#EF4444]">
                {fieldErrors.email}
              </p>
            ) : null}
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="grid gap-2">
              <Label htmlFor="phone">Official Business Phone</Label>
              <Input
                id="phone"
                type="tel"
                inputMode="tel"
                autoComplete="tel"
                placeholder="021-3456789 or 0300-1234567"
                value={form.phone}
                onChange={(event) => updateField("phone", event.target.value)}
                onBlur={() => validateSingleField(1, "phone", form)}
                aria-invalid={Boolean(fieldErrors.phone)}
                aria-describedby={fieldErrors.phone ? "phone-error" : undefined}
                className="h-11 bg-primary-soft border border-border text-foreground"
              />
              {fieldErrors.phone ? (
                <p id="phone-error" className="text-xs text-[#EF4444]">
                  {fieldErrors.phone}
                </p>
              ) : null}
            </div>

            <div className="grid gap-2">
              <Label htmlFor="businessWhatsapp">Business WhatsApp (optional)</Label>
              <Input
                id="businessWhatsapp"
                type="tel"
                inputMode="tel"
                placeholder="0300-1234567"
                value={form.businessWhatsapp}
                onChange={(event) => updateField("businessWhatsapp", event.target.value)}
                className="h-11 bg-primary-soft border border-border text-foreground"
              />
            </div>
          </div>
        </div>
      ) : null}

      {/* Stage 2: Venue Overview */}
      {form.step === 2 ? (
        <div className="grid gap-5">
          <div className="grid gap-2">
            <Label htmlFor="venueName">Primary branch name</Label>
            <Input
              id="venueName"
              placeholder="e.g. Bahadurabad Futsal Arena"
              value={form.venueName}
              onChange={(event) => updateField("venueName", event.target.value)}
              onBlur={() => validateSingleField(2, "venueName", form)}
              aria-invalid={Boolean(fieldErrors.venueName)}
              aria-describedby={fieldErrors.venueName ? "venueName-error" : undefined}
              className="h-11 bg-primary-soft border border-border text-foreground"
            />
            {fieldErrors.venueName ? (
              <p id="venueName-error" className="text-xs text-[#EF4444]">
                {fieldErrors.venueName}
              </p>
            ) : (
              <p className="text-xs text-muted-foreground">
                Register just your primary branch now to finish onboarding quickly.
              </p>
            )}
          </div>

          <div className="grid gap-2">
            <Label id="primaryCategory-label">Primary category</Label>
            <div
              role="radiogroup"
              aria-labelledby="primaryCategory-label"
              className="grid grid-cols-2 gap-2.5"
            >
              {CATEGORY_OPTIONS.map((option) => {
                const Icon = option.icon
                const selected = form.primaryCategory === option.value
                return (
                  <button
                    key={option.value}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    onClick={() => updateField("primaryCategory", option.value)}
                    className={cn(
                      "flex items-start gap-2.5 rounded-xl border p-3 text-left transition-all",
                      selected
                        ? "border-primary bg-primary/10 ring-2 ring-primary/20"
                        : "border-border bg-background hover:border-primary/40 hover:bg-muted/40",
                    )}
                  >
                    <Icon
                      className={cn(
                        "mt-0.5 size-4 shrink-0",
                        selected ? "text-primary" : "text-muted-foreground",
                      )}
                    />
                    <span className="min-w-0">
                      <span className="block text-xs font-semibold text-foreground">
                        {option.label}
                      </span>
                      <span className="block text-[11px] text-muted-foreground">
                        {option.hint}
                      </span>
                    </span>
                  </button>
                )
              })}
            </div>
            {fieldErrors.primaryCategory ? (
              <p className="text-xs text-[#EF4444]">{fieldErrors.primaryCategory}</p>
            ) : null}
          </div>

          <div className="grid gap-2">
            <div className="flex items-center justify-between gap-2">
              <Label htmlFor="description">Facilities summary</Label>
              <span
                className={cn(
                  "text-xs tabular-nums",
                  descriptionLength > MAX_DESCRIPTION_LENGTH ||
                    (descriptionLength > 0 && descriptionLength < MIN_DESCRIPTION_LENGTH)
                    ? "text-[#EF4444]"
                    : "text-muted-foreground",
                )}
              >
                {descriptionLength}/{MAX_DESCRIPTION_LENGTH}
              </span>
            </div>
            <Textarea
              id="description"
              placeholder="Briefly describe your courts, turf/surface, gaming setups, lighting, and parking."
              value={form.description}
              maxLength={MAX_DESCRIPTION_LENGTH}
              onChange={(event) => updateField("description", event.target.value)}
              onBlur={() => validateSingleField(2, "description", form)}
              aria-invalid={Boolean(fieldErrors.description)}
              aria-describedby={fieldErrors.description ? "description-error" : "description-hint"}
              rows={4}
            />
            {fieldErrors.description ? (
              <p id="description-error" className="text-xs text-[#EF4444]">
                {fieldErrors.description}
              </p>
            ) : (
              <p id="description-hint" className="text-xs text-muted-foreground">
                Minimum {MIN_DESCRIPTION_LENGTH} characters. Pre-fills your primary draft branch profile.
              </p>
            )}
          </div>

          <label
            htmlFor="multiBranchPlanned"
            className={cn(
              "flex cursor-pointer items-start gap-3 rounded-xl border p-3.5 transition-colors",
              form.multiBranchPlanned
                ? "border-[#a21c78]/50 bg-[#a21c78]/[0.06]"
                : "border-border bg-muted/20 hover:border-[#a21c78]/30",
            )}
          >
            <Checkbox
              id="multiBranchPlanned"
              checked={form.multiBranchPlanned}
              onCheckedChange={(checked) => updateField("multiBranchPlanned", checked === true)}
              className="mt-0.5 data-[state=checked]:border-[#a21c78] data-[state=checked]:bg-[#a21c78]"
            />
            <span className="space-y-0.5">
              <span className="block text-xs font-semibold text-foreground">
                I plan to add more branches later
              </span>
              <span className="block text-[11px] leading-relaxed text-muted-foreground">
                No extra forms required right now. Once approved, you can add unlimited branches from{" "}
                <strong>Venues &amp; Branches</strong> inside your dashboard.
              </span>
            </span>
          </label>
        </div>
      ) : null}

      {/* Stage 3: Location & Proof */}
      {form.step === 3 ? (
        <div className="grid gap-4">
          <div className="grid gap-2">
            <Label htmlFor="city">City</Label>
            <Select
              value={form.city}
              onValueChange={(value) => updateField("city", value)}
            >
              <SelectTrigger
                id="city"
                className="h-11 w-full"
                aria-invalid={Boolean(fieldErrors.city)}
              >
                <SelectValue placeholder="Select your city" />
              </SelectTrigger>
              <SelectContent>
                {PAKISTAN_CITIES.map((cityName) => (
                  <SelectItem key={cityName} value={cityName}>
                    {cityName}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {fieldErrors.city ? (
              <p className="text-xs text-[#EF4444]">{fieldErrors.city}</p>
            ) : null}
          </div>

          <div className="grid gap-2">
            <Label htmlFor="venueAddress">Street & area address</Label>
            <Input
              id="venueAddress"
              placeholder="e.g. Plot 12, Block B, Bahadurabad"
              value={form.venueAddress}
              onChange={(event) => updateField("venueAddress", event.target.value)}
              onBlur={() => validateSingleField(3, "venueAddress", form)}
              aria-invalid={Boolean(fieldErrors.venueAddress)}
              aria-describedby={fieldErrors.venueAddress ? "venueAddress-error" : undefined}
              className="h-11 bg-primary-soft border border-border text-foreground"
            />
            {fieldErrors.venueAddress ? (
              <p id="venueAddress-error" className="text-xs text-[#EF4444]">
                {fieldErrors.venueAddress}
              </p>
            ) : null}
          </div>

          <div className="grid gap-2">
            <Label>Exact Map Pin</Label>
            <VenueMapPicker
              latitude={form.latitude}
              longitude={form.longitude}
              onChange={({ latitude, longitude }) =>
                setForm((current) => ({ ...current, latitude, longitude }))
              }
            />
          </div>

          <div
            className={cn(
              "grid gap-3 rounded-2xl border p-4",
              fieldErrors.verificationImages ? "border-destructive/60 bg-destructive/5" : "",
            )}
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <Label htmlFor="verificationImages" className="flex items-center gap-1.5">
                  <ShieldCheck className="size-4 text-primary" />
                  Primary branch media (optional · {form.verificationImages.length}/{MAX_VERIFICATION_IMAGES})
                </Label>
                <p className="mt-1 text-xs text-muted-foreground">
                  Upload 0–5 photos of your primary branch now, or add full galleries after approval.
                </p>
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={isUploading || form.verificationImages.length >= MAX_VERIFICATION_IMAGES}
                onClick={() => fileInputRef.current?.click()}
              >
                {isUploading ? (
                  <LoaderCircle className="animate-spin" />
                ) : (
                  <ImagePlus />
                )}
                {uploadStatus
                  ? `Uploading ${uploadStatus.current}/${uploadStatus.total}…`
                  : "Upload photos"}
              </Button>
              <input
                ref={fileInputRef}
                id="verificationImages"
                type="file"
                accept="image/jpeg,image/png,image/webp"
                multiple
                className="sr-only"
                onChange={handleFiles}
              />
            </div>

            {uploadError ? (
              <Notice tone="warning" title="Upload failed">
                {uploadError}
              </Notice>
            ) : null}

            {fieldErrors.verificationImages ? (
              <p className="text-xs text-[#EF4444]">{fieldErrors.verificationImages}</p>
            ) : null}

            {form.verificationImages.length === 0 ? (
              <div className="rounded-xl border border-dashed bg-muted/20 px-4 py-6 text-center text-xs text-muted-foreground">
                Optional during signup. You can upload cover banners and gallery photos per branch
                inside your Partner Portal.
              </div>
            ) : (
              <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                {form.verificationImages.map((url, index) => (
                  <li key={url} className="group relative overflow-hidden rounded-xl border bg-muted/20">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={url}
                      alt={`Venue verification proof ${index + 1}`}
                      className="aspect-[4/3] w-full object-cover"
                    />
                    <span className="absolute left-1.5 top-1.5 rounded-md bg-foreground/75 px-1.5 py-0.5 text-[10px] font-semibold text-background">
                      #{index + 1}
                    </span>
                    <button
                      type="button"
                      aria-label={`Remove verification photo ${index + 1}`}
                      onClick={() => removeImage(index)}
                      className="absolute right-1.5 top-1.5 rounded-full bg-foreground/80 p-1 text-background transition-opacity hover:bg-foreground"
                    >
                      <X className="size-3.5" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      ) : null}

      {/* Footer Navigation */}
      <div className="flex items-center justify-between gap-3 border-t pt-4">
        {form.step > 1 ? (
          <Button
            type="button"
            variant="outline"
            size="lg"
            onClick={handleBack}
            disabled={isSubmitting || isUploading}
          >
            <ArrowLeft />
            Back
          </Button>
        ) : (
          <div />
        )}

        {form.step < 3 ? (
          <Button type="button" size="lg" onClick={handleNext}>
            Next
            <ArrowRight />
          </Button>
        ) : (
          <Button
            type="submit"
            size="lg"
            disabled={isSubmitting || isUploading}
          >
            {isSubmitting ? (
              <>
                <LoaderCircle className="animate-spin" />
                Submitting…
              </>
            ) : (
              <>
                Submit Application
                <ArrowRight />
              </>
            )}
          </Button>
        )}
      </div>
    </form>
  )
}
