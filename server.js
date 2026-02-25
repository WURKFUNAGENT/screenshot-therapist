const express = require("express");
const path = require("path");
const https = require("https");

const app = express();
const PORT = process.env.PORT || 3000;
const MAX_RETRIES = 2;

app.use(express.json({ limit: "20mb" }));
app.use(express.static(path.join(__dirname, "public")));

app.get("/", (_req, res) => {
  res.sendFile(path.join(__dirname, "public", "index.html"));
});

app.get("/api/health", (_req, res) => {
  res.json({ status: "ok", timestamp: new Date().toISOString() });
});

app.post("/api/analyze", async (req, res) => {
  const { image, context } = req.body;

  if (!image) {
    return res.status(400).json({ error: "No screenshot provided." });
  }

  const imageUrl = image.startsWith("data:") ? image : `data:image/jpeg;base64,${image}`;

  const prompt = `You are "Screenshot Therapist" — a witty, insightful AI that analyzes chat screenshots and tells people what's REALLY going on.

Analyze this chat screenshot carefully. Read every message, understand the dynamic between the people, and provide:

1. **THE VIBE CHECK** (2-3 sentences): What's the overall energy/dynamic of this conversation? Be direct and a little sassy.

2. **WHAT'S REALLY GOING ON** (3-5 bullet points): Read between the lines. What are the subtext, hidden signals, power dynamics, or red/green flags? Be specific — reference actual messages from the screenshot.

3. **THE DIAGNOSIS** (1 sentence): Give a short, punchy "relationship diagnosis" like a therapist would — but make it entertaining. Examples: "Classic breadcrumbing with a side of attachment anxiety" or "This is healthy communication, you're overthinking it bestie."

4. **SUGGESTED REPLIES** (give exactly 3 options):
   - 😎 **Confident**: A reply that shows you're secure and unbothered
   - 😏 **Flirty/Playful**: A fun, light reply
   - 🧠 **Mature**: A thoughtful, emotionally intelligent reply

${context ? `Additional context from the user: "${context}"` : ""}

Keep the tone fun, gen-z friendly, slightly sassy but never mean. Use plain language. Be genuinely helpful underneath the humor. Format your response in clean markdown.`;

  const payload = JSON.stringify({
    model: "google/gemini-2.5-flash",
    messages: [
      {
        role: "user",
        content: [
          { type: "image_url", image_url: { url: imageUrl } },
          { type: "text", text: prompt },
        ],
      },
    ],
  });

  let lastError = null;

  for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
    try {
      if (attempt > 0) console.log(`Retry attempt ${attempt}/${MAX_RETRIES}...`);

      const result = await callOpenRouter(payload);
      const parsed = JSON.parse(result);

      if (parsed.error) {
        console.error("OpenRouter error:", parsed.error);
        lastError = parsed.error.message || "AI service returned an error.";
        if (attempt < MAX_RETRIES) continue;
        return res.status(502).json({ error: lastError });
      }

      const choice = parsed.choices && parsed.choices[0];
      if (!choice || !choice.message) {
        lastError = "No response from AI service.";
        if (attempt < MAX_RETRIES) continue;
        return res.status(502).json({ error: lastError });
      }

      const content = choice.message.content;
      if (!content || typeof content !== "string" || content.trim().length < 50) {
        lastError = "The AI couldn't read this screenshot. Try a clearer image.";
        if (attempt < MAX_RETRIES) continue;
        return res.status(502).json({ error: lastError });
      }

      return res.json({ analysis: content });
    } catch (err) {
      console.error(`Analyze error (attempt ${attempt + 1}):`, err.message);
      lastError = err.message;
      if (attempt < MAX_RETRIES) continue;
    }
  }

  res.status(500).json({ error: "Failed to analyze screenshot after multiple attempts. Please try again." });
});

function callOpenRouter(payload) {
  return new Promise((resolve, reject) => {
    const options = {
      hostname: "openrouter.ai",
      path: "/api/v1/chat/completions",
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${process.env.OPENROUTER_API_KEY}`,
        "Content-Length": Buffer.byteLength(payload),
      },
    };

    const req = https.request(options, (res) => {
      let body = "";
      res.on("data", (chunk) => (body += chunk));
      res.on("end", () => resolve(body));
    });

    req.on("error", reject);
    req.setTimeout(120000, () => {
      req.destroy(new Error("Request timed out"));
    });
    req.write(payload);
    req.end();
  });
}

app.listen(PORT, () => {
  console.log(`Screenshot Therapist running on port ${PORT}`);
});
