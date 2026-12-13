# Function Edit

A mobile-first test app for wedding guests. The question it answers: **can AI reliably pull clothing pieces out of real Indian wedding photos?**

## How it works

1. **Add from a photo.** On an iPhone, the button opens the camera or photo library. The browser shrinks the photo so its long edge is at most 1600 px (JPEG), to keep costs low.
2. **AI finds the pieces.** The photo goes to one server route, `app/api/extract/route.ts`, which calls the Anthropic API with the model `claude-sonnet-5-5`. Claude is told to ignore faces and people and list every visible piece, including dupattas and jewelry. The browser also sends a short list of what's already in your closet (id, name, category, subcategory, colors, work; the 300 most recent pieces). It returns JSON only (enforced with structured outputs): each piece has `name`, `category` (outfit, jewelry, bag, shoes, other), a jewelry `subcategory` (necklace, earrings, rings, bracelets and bangles, watches, headpiece, other), `colors`, `work`, a `box`, and a `match_id` plus short reason when it is very likely a piece already in your closet. The route sends closet pieces to Claude as short refs (c1, c2...) and maps them back to real ids, dropping any match that doesn't point at a real piece. Claude gives the box in pixels, which it locates more accurately than fractions. The route checks the JSON and converts the box to fractions (x1, y1, x2, y2 of the photo's width and height) before sending it to the browser.
3. **Check the pieces.** The photo shows a large numbered dot at the center of each piece; dots that would overlap are nudged apart. The checklist below is numbered to match. Tap a dot to highlight its row; tap a row (or its number) to outline its piece on the photo. Each row has a checkbox (ticked by default), editable name and category, and a jewelry type for jewelry. "Add a missed piece" adds a row for anything the AI missed.
   - **Already in your closet.** When the AI suggests a match, the row shows "Already in your closet: [name]" with the reason and two buttons. **Same piece** adds no duplicate and records that you wore it again; **It's different** adds it as new. You must answer every suggested match before saving.
   - **This is already in my closet.** On any new piece, this lets you pick the closet piece it is, for duplicates the AI missed.
4. **Save to closet.** Ticked pieces are saved with a small thumbnail cropped from the photo. Everything is kept in the browser's `localStorage`. Nothing is stored on a server.
5. **Closet.** A grid of saved pieces, with filters for All, Outfits, Jewelry, Bags and Shoes. Choosing Jewelry shows a second row: Necklaces, Earrings, Rings, Bracelets & bangles, Watches, Headpieces, Other. Pieces worn more than once show "Worn N times".

If the AI call fails or returns bad JSON, the app shows a friendly message with **Try again**, which resends the same photo.

### Accuracy tracker

Each time you save a photo, the app records:

| Count | Meaning |
|---|---|
| Found | Pieces the AI listed |
| Kept without edits | Ticked, name and category unchanged |
| Edited | Ticked, but you changed the name, category or jewelry type |
| Unticked | AI pieces you unticked (wrong or unwanted) |
| Added by hand | Pieces the AI missed and you added |
| Matches suggested | AI pieces it said were already in your closet |
| Matches confirmed | Suggested matches you marked "Same piece" |
| Duplicates missed | AI pieces with no correct match that you linked by hand |

A piece recorded as worn again (confirmed or linked by hand) counts as kept without edits, since its name and category come from the closet piece; how well the AI spots duplicates is measured by the three match counts instead.

The **Test results** screen totals these and shows the headline number: **kept without edits ÷ found**. The goal is 80% or more across 50 photos. It also shows the share of real pieces the AI spotted (found ÷ (found + added by hand)), since the headline alone doesn't penalise misses. "Discard this photo" leaves no record; a save always does, even with nothing ticked.

Results and closet live in one browser on one device. Clearing Safari's website data deletes them.

## Project layout

```
app/page.tsx               Add photo → review checklist → save
app/closet/page.tsx        Closet grid and filters
app/results/page.tsx       Test results
app/api/extract/route.ts   Server route that calls Claude (holds the API key)
lib/image.ts               In-browser resize and thumbnail crop
lib/dots.ts                Places the numbered dots and nudges overlapping ones apart
lib/storage.ts             localStorage helpers
lib/types.ts               Shared types
```

## Run locally

Requires Node.js 20 or later.

```bash
npm install
cp .env.example .env.local   # then put your key in ANTHROPIC_API_KEY
npm run dev
```

Open http://localhost:3000. To try it on your phone, open your computer's local IP address on port 3000 while both are on the same Wi-Fi.

## Deploy on Vercel

1. Get an Anthropic API key from https://platform.claude.com (Settings → API keys).
2. In Vercel, choose **Add New → Project** and import this GitHub repository. Vercel detects Next.js; keep the default settings.
3. Before deploying, open **Environment Variables** and add `ANTHROPIC_API_KEY` with your key (all environments).
4. Click **Deploy**, then open the URL on your iPhone. Tip: Share → Add to Home Screen makes it feel like an app.

If you add or change the key after deploying, redeploy (Deployments → ⋯ → Redeploy) so it takes effect.

**Keeping the key safe:** the key is read only in the server route via `process.env.ANTHROPIC_API_KEY`. It is never prefixed with `NEXT_PUBLIC_`, so Next.js never sends it to the browser. Note that the deployed URL has no login, so anyone who has it can spend your API credit; set a monthly spend limit in the Anthropic Console.

**Timeouts:** a photo usually takes 10 to 40 seconds. The route allows up to 120 seconds (`maxDuration`), which fits Vercel's default limits.

## Cost

Each photo is one Claude Sonnet 5.5 request: roughly 2,500 image tokens plus the response and the model's reasoning. Expect around 1 to 3 cents per photo, so a 50-photo test costs about a dollar or two.
