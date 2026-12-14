# Note

**What I built.** All five items in the brief. Staff upload a parts CSV and get a review page before anything goes live: every price change with old and new price, every rejected row with its reason, and any price that looks wrong flagged for a tick. The upload is also checked as a whole, so last year's price list is stopped with a warning. Garages log in and see only their own price, ex VAT, and whether a part is in stock. Staff can change a garage's level. There are 154 automated tests. I built it with Claude Code: I directed the design and decisions and had each piece explained to me; the AI wrote the code.

**Calls I made where the brief was open.** More detail is in the README.
- Same part number twice with different prices: both rows are rejected. The app does not guess.
- An upload updates and adds by default and removes nothing. Every upload has a preview and an undo.
- A value that could mean two things (`1,250`) is rejected, not guessed.
- Stock shows as in or out of stock, not the count.
- Money is held in cents; half a cent rounds up.
- No React. The server builds the pages, which is less to go wrong.

**What I would do next.** A record of who changed a level and when. Reading Excel files directly instead of asking for CSV. Fixing a rejected row in the app. Letting the client set the flag and warning levels. Clearing out old versions.

**One thing the AI got wrong.** The first upload preview only showed totals, like "8 price changes", not the prices. I tested it with a file where a clutch kit was typed as 26.50 instead of 265.00. Nothing warned me and the wrong price went live. I had it rebuilt: every change is now listed with old and new price, and a price that looks wrong must be ticked before the list goes live.

**Prompts that mattered.**
1. "...our whole upload speadsheet system ... isnt handled well enough for the real word ... run through all senarios and how the app handles them and then make a judgemnt call if its good enough or if we can make it better." This turned the preview from a count into a real review.
2. "...fully test the app end to end on both sides just how a staff or a client would ... dont try to cheat them be harsh on your testing criteria." It found three gaps the earlier tests missed: a form on another website could log a user out, a hidden character crashed the search, and there was no limit on password guesses. All fixed, each with a test.
