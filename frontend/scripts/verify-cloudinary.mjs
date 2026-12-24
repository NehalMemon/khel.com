import crypto from "node:crypto"

const cloudName = process.env.CLOUDINARY_CLOUD_NAME?.trim()
const apiKey = process.env.CLOUDINARY_API_KEY?.trim()
const apiSecret = process.env.CLOUDINARY_API_SECRET?.trim()

if (!cloudName || !apiKey || !apiSecret) {
  console.log(
    JSON.stringify({
      ok: false,
      reason: "CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, or CLOUDINARY_API_SECRET is not set in local env.",
    }),
  )
  process.exit(0)
}

const timestamp = Math.floor(Date.now() / 1000)
const folder = "khel-verify"
const signature = crypto
  .createHash("sha1")
  .update(`folder=${folder}&timestamp=${timestamp}${apiSecret}`)
  .digest("hex")

const tinyPngBase64 =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII="

const form = new FormData()
form.append("file", tinyPngBase64)
form.append("api_key", apiKey)
form.append("timestamp", String(timestamp))
form.append("folder", folder)
form.append("signature", signature)

const res = await fetch(`https://api.cloudinary.com/v1_1/${cloudName}/image/upload`, {
  method: "POST",
  body: form,
})
const data = await res.json()
console.log(
  JSON.stringify({
    ok: res.ok && typeof data.secure_url === "string" && data.secure_url.includes(`res.cloudinary.com/${cloudName}`),
    secure_url: data.secure_url ?? null,
    public_id: data.public_id ?? null,
  }),
)
