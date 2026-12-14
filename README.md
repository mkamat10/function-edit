# Function Edit

Two parts, one Next.js app:

- **`/`: the public waitlist page.** Sign-ups (email, city, weddings this season) are saved to a Supabase table that the public can add to but never read.
- **`/test`: the private photo test,** behind a password. It answers one question: **can AI reliably pull clothing pieces out of real Indian wedding photos?** Everything below "How it works" describes this part.

## How it works

1. **Add from a photo.** On an iPhone, the button opens the camera or photo library. The browser shrinks the photo so its long edge is at most 1600 px (JPEG), to keep costs low.
2. **AI finds the people.** The photo goes to `app/api/people/route.ts`, which asks Claude how many people are in it and for a box around each, ordered left to right. With one person (or none), the app goes straight to step 3 with the whole photo.
   - **Group photos (2 or more people):** the app shows each person outlined and numbered and asks "Whose look should I save?". Tap one or more people, on the photo or in the list. Or type a description such as "the person second from the right" or "the woman in the pink saree": the app draws the numbered outlines onto the photo and asks Claude which person you mean, then selects them so you can check before going on. "Use the whole photo instead" is there for when the AI missed someone.
   - **Each chosen person is analyzed on their own.** The app crops that person (plus a small margin) out of the original, full-resolution photo, so small details like jewelry keep as many pixels as possible, and sends only the crop. Piece boxes come back relative to the crop and are moved back onto the full photo. With several people, the crops are analyzed in parallel and the checklist is grouped by person.
3. **AI finds the pieces.** The photo (or each person's crop) goes to `app/api/extract/route.ts`, which calls the Anthropic API with the model `claude-sonnet-5-5`. Claude is told to ignore faces and people and list every visible piece, including dupattas and jewelry. The browser also sends a short list of what's already in your closet (id, name, category, subcategory, colors, work; the 300 most recent pieces). It returns JSON only (enforced with structured outputs): each piece has `name`, `category` (outfit, jewelry, bag, shoes, other), a jewelry `subcategory` (necklace, earrings, rings, bracelets and bangles, watches, headpiece, other), `colors`, `work`, a `box`, and a `match_id` plus short reason when it is very likely a piece already in your closet. The route sends closet pieces to Claude as short refs (c1, c2...) and maps them back to real ids, dropping any match that doesn't point at a real piece. Claude gives the box in pixels, which it locates more accurately than fractions. The route checks the JSON and converts the box to fractions (x1, y1, x2, y2 of the photo's width and height) before sending it to the browser.
4. **Check the pieces.** The photo shows a large numbered dot at the center of each piece; dots that would overlap are nudged apart. The checklist below is numbered to match. Tap a dot to highlight its row; tap a row (or its number) to outline its piece on the photo. Each row has a checkbox (ticked by default), editable name and category, and a jewelry type for jewelry. "Add a missed piece" adds a row for anything the AI missed.
   - **Already in your closet.** When the AI suggests a match, the row shows "Already in your closet: [name]" with the reason and two buttons. **Same piece** adds no duplicate and records that you wore it again; **It's different** adds it as new. You must answer every suggested match before saving.
   - **This is already in my closet.** On any new piece, this lets you pick the closet piece it is, for duplicates the AI missed.
   - **Designer, collection and price.** The AI also reads screenshots (Instagram posts, designer websites, order confirmations) for each piece's designer or brand (from the handle, caption, logo or page text), the collection name and the price, with a confidence for the designer: "high" if the name or handle is visible, "low" if guessed. For group photos, text outside a person's crop (like a caption) is read off the full photo first and passed along. Every piece has a **Designer** field with autocomplete.
   - **It never invents a designer.** A high-confidence reading is filled in only when it matches the designers table, by name, Instagram handle or alias, ignoring padding like "official", "india", "hq", web addresses and trailing numbers (so "@monishajaising" and "manishmalhotra05" match). A clear reading that isn't in the table stays blank with **Add as new designer**. A low-confidence guess stays blank with "Is it?" and is used only if you say yes. When a clear reading matched a designer you picked, the app remembers that spelling (and the handle, if the designer had none) for next time.
5. **Save.** The app asks **"Do you own this?"**: **In my closet** or **Wishlist**. Ticked pieces are saved with a small thumbnail cropped from the photo. Everything is kept in the browser's `localStorage`. Nothing is stored on a server.
6. **Closet and Wishlist.** Grids of saved pieces, with filters for All, Outfits, Jewelry, Bags and Shoes, and a designer filter. Choosing Jewelry shows a second row: Necklaces, Earrings, Rings, Bracelets & bangles, Watches, Headpieces, Other. Closet pieces worn more than once show "Worn N times"; wishlist pieces have "I bought it: move to closet". Closet matching ("Already in your closet") only looks at pieces you own.
7. **Designers.** A table of designers (name, Instagram handle, website, aliases), reached from the Closet or Wishlist. It starts with about 25 well-known Indian designers and labels, names only: add handles and websites as you go.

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
| Group photo | 2 or more people found; also records how many were analyzed |
| Right person on first try | When you describe a person: whether the AI's first pick was kept unchanged. It counts as a miss if it picked nobody, if you tapped to change the selection afterwards, described again, or switched to the whole photo. Photos where you only tapped aren't counted. |

A piece recorded as worn again (confirmed or linked by hand) counts as kept without edits, since its name and category come from the closet piece; how well the AI spots duplicates is measured by the three match counts instead.

The **Test results** screen totals these and shows the headline number: **kept without edits ÷ found**. The goal is 80% or more across 50 photos. It also shows the share of real pieces the AI spotted (found ÷ (found + added by hand)), since the headline alone doesn't penalise misses. "Discard this photo" leaves no record; a save always does, even with nothing ticked.

Results and closet live in one browser on one device. Clearing Safari's website data deletes them.

## Project layout

```
app/page.tsx               Public waitlist page (home)
app/api/waitlist/route.ts  Saves a sign-up to Supabase (insert only)
components/WaitlistForm.tsx    The sign-up form and thank-you message
supabase/waitlist.sql      SQL for the waitlist table and its security policy
proxy.ts                   Password gate for /test, /api/extract and /api/people
lib/testAuth.ts            Signed cookie for the password gate
app/test/login/            Password page
app/api/test-login/route.ts    Checks the password and sets the cookie
app/test/(app)/page.tsx    Add photo → review checklist → save
app/test/(app)/closet/     Closet grid and filters (also wishlist/, designers/)
app/test/(app)/results/    Test results
app/api/people/route.ts    Server route: finds people, and picks one from a description
app/api/extract/route.ts   Server route: finds the pieces in a photo or crop
lib/claude.ts              Shared server code that calls Claude (holds the API key)
lib/image.ts               In-browser resize and thumbnail crop
lib/dots.ts                Places the numbered dots and nudges overlapping ones apart
lib/designers.ts           Designers table and matching
components/DesignerField.tsx   Designer field: autocomplete, questions, add new
components/PieceGrid.tsx   Closet and Wishlist grids with filters
lib/storage.ts             localStorage helpers
lib/types.ts               Shared types
```

## Run locally

Requires Node.js 20 or later.

```bash
npm install
cp .env.example .env.local   # then fill in the four values
npm run dev
```

Open http://localhost:3000 for the waitlist and http://localhost:3000/test for the photo test. To try it on your phone, open your computer's local IP address on port 3000 while both are on the same Wi-Fi.

## Set up Supabase (waitlist)

1. Create a project at https://supabase.com.
2. Open **SQL Editor → New query**, paste everything in `supabase/waitlist.sql` and click **Run**.
3. Open **Project Settings → API** and copy the **Project URL** (`SUPABASE_URL`) and the **anon public** key (`SUPABASE_ANON_KEY`).
4. Read sign-ups in **Table Editor → waitlist** (you are signed in as the owner, so row-level security doesn't hide them from you). Never use the `service_role` key in this app.

## Deploy on Vercel

1. Get an Anthropic API key from https://platform.claude.com (Settings → API keys).
2. In Vercel, choose **Add New → Project** and import this GitHub repository. Vercel detects Next.js; keep the default settings.
3. Before deploying, open **Environment Variables** and add, for all environments: `ANTHROPIC_API_KEY`, `TEST_PASSWORD`, `SUPABASE_URL` and `SUPABASE_ANON_KEY`.
4. Click **Deploy**, then open the URL on your iPhone. The photo test is at `/test`. Tip: Share → Add to Home Screen makes it feel like an app.

If you add or change a variable after deploying, redeploy (Deployments → ⋯ → Redeploy) so it takes effect.

**Keeping the key safe:** the key is read only in the server route via `process.env.ANTHROPIC_API_KEY`. It is never prefixed with `NEXT_PUBLIC_`, so Next.js never sends it to the browser. `/test` and the two photo API routes need `TEST_PASSWORD`; without it set they stay locked. The password is checked on the server and remembered for 30 days in an httpOnly cookie; change `TEST_PASSWORD` to sign everyone out. It's a simple shared password, so still set a monthly spend limit in the Anthropic Console. The Supabase keys are also read only on the server.

**Timeouts:** a photo usually takes 10 to 40 seconds. The route allows up to 120 seconds (`maxDuration`), which fits Vercel's default limits.

## Cost

Each photo is one request to find the people plus one to find the pieces, and one more for each extra person you analyze (and one per description you type). Each request is roughly 2,500 image tokens plus the response and the model's reasoning. Expect around 2 to 5 cents for a one-person photo and a few cents more per extra person, so a 50-photo test costs a few dollars.
