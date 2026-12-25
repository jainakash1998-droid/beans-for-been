# 🫘 Beans for Been

Free, no-account web app. It builds a 7-day high-protein, **halal, no-fish** meal plan from
**real recipes** on trusted food sites. It works on phones and computers.

**Default profile:** female, 120 lb, 5'6" (about 2,100 kcal and 109 g protein per day). You can change it in the Profile tab.

## What's inside
- `index.html`, `css/`, `js/app.js`: the whole app. It runs in the browser with no server and no LLM.
- `data/recipes.js`: about 600 real recipes. Each has a link, photo, ingredients, and calories and macros per serving.
- `scripts/build_recipes.py`: rebuilds `data/recipes.js` from the recipe sites (needs only Python 3).
- **Explore** tab: extra ideas from TheMealDB (free API), filtered for halal and no fish.

## Run it locally
Open `index.html` in a browser, or run `python3 -m http.server` and visit http://localhost:8000.

## Share it for free (GitHub Pages)
1. Create a free GitHub account and a new public repository.
2. Upload these files (or `git push`).
3. In the repo, open Settings → Pages → Deploy from branch → `main` / root.
4. Share the link `https://<you>.github.io/<repo>/`. The **Share** button inside the app also creates a link to your exact plan.

(Cloudflare Pages and Netlify also have free tiers and work the same way.)

## Refresh the recipes
`python3 scripts/build_recipes.py` (takes a few minutes). It keeps only recipes with nutrition data and drops anything with pork, alcohol, gelatin, fish or shellfish.

## Notes
- Nutrition numbers are the recipe authors' estimates per serving.
- Always confirm that meat and packaged items (sauces, protein powder) are halal-certified.
- Cooking instructions stay on the original sites. The app links to them.
