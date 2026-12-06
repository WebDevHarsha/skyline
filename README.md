Minimal VCT player lookup using GRID data.

Add your GRID key to `.env.local`:

```text
GRID_API_KEY=your_grid_api_key
```

Run the app with `npm run dev`, then open `http://localhost:3000`. The Operator and Fade pages are available at `/operator` and `/fade`; choose a VCT tournament and load its player list.

The API key is used only by server routes. The player pages use GRID Central Data and Series State; Operator results are based on recorded Operator kills.
