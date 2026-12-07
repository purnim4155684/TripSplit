import 'dotenv/config';
import express, { type Request, type Response } from 'express';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer as createViteServer } from 'vite';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = 3000;

function getGeminiClients() {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    return null;
  }

  const ai = new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });

  const decisionsAi = new GoogleGenAI({
    apiKey,
    apiVersion: 'v1beta',
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });

  return { ai, decisionsAi };
}

async function startServer() {
  const app = express();
  const httpServer = http.createServer(app);
  app.use(express.json({ limit: '1mb' }));

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ ok: true });
  });

  app.post('/api/decisions/analyze-expense', async (req: Request, res: Response) => {
    const clients = getGeminiClients();
    if (!clients) {
      return res.status(503).json({
        error: 'GEMINI_API_KEY is not configured on the server. Add it in Settings > Secrets to enable Smart Expense Analysis.',
      });
    }

    const { title, notes, amountMajor, currency, participantCount, totalMemberCount, isFixedAdvance } =
      req.body ?? {};

    if (typeof title !== 'string' || title.trim().length === 0 || title.trim().length > 200) {
      return res.status(400).json({ error: 'Please provide an expense title (1–200 characters) before analyzing.' });
    }

    const expensePayload = {
      title: title.trim(),
      notes: typeof notes === 'string' ? notes.trim().slice(0, 400) : '',
      amount: typeof amountMajor === 'number' && Number.isFinite(amountMajor) ? amountMajor : null,
      currency: typeof currency === 'string' ? currency : 'INR',
      participantCount: typeof participantCount === 'number' ? participantCount : null,
      totalMemberCount: typeof totalMemberCount === 'number' ? totalMemberCount : null,
      isFixedAdvance: Boolean(isFixedAdvance),
    };

    const reviewCriteria = [
      'Standard group expense: routine shared cost matching trip activities with clear split.',
      'Quick verification suggested: advance booking, high-ticket item, or partial group split worth confirming.',
      'Admin review recommended: sounds like a personal purchase, ambiguous title, or mismatched participant count.',
    ];

    try {
      const result = await clients.decisionsAi.decisions.create({
        model: 'gemini-decision-1',
        input: [{ type: 'text', text: JSON.stringify(expensePayload) }],
        questions: {
          category: {
            type: 'choice',
            instructions: 'Which TripSplit expense category best fits the `title` and `notes`?',
            criteria: {
              activities: 'Tours, attraction tickets, boat rides, safaris, adventure gear, or sightseeing.',
              food: 'Meals, restaurants, cafes, street food, drinks, groceries, or snacks.',
              other: 'Tips, SIM cards, medical supplies, misc fees, or anything outside the other categories.',
              shopping: 'Souvenirs, gifts, clothing, crafts, or personal retail purchases.',
              stay: 'Hotels, hostels, homestays, resorts, Airbnb, camping, or lodging.',
              transport: 'Trains, flights, buses, cabs, fuel, scooter/car rentals, tolls, or parking.',
            },
          },
          is_shared_group_expense: {
            type: 'noul',
            instructions: 'Does this expense appear to be a genuine shared group trip cost rather than a strictly personal item?',
            criteria: {
              true_description: 'Lodging, group meals, shared transport, group activities, or shared supplies.',
              false_description: 'Explicitly personal souvenir, gift for family back home, or individual personal shopping.',
            },
          },
          fairness_review_level: {
            type: 'score',
            instructions: 'How much admin split review does this expense warrant based on title, fixed advance flag, and participant scope?',
            criteria: reviewCriteria,
          },
        },
      });

      if (!result.answers) {
        return res.status(400).json({
          error: 'The expense check could not be evaluated due to content filtering.',
          promptFeedback: (result as unknown as { prompt_feedback?: unknown }).prompt_feedback ?? null,
        });
      }

      const catAnswer = result.answers.category;
      const sharedAnswer = result.answers.is_shared_group_expense;
      const reviewAnswer = result.answers.fairness_review_level;

      const suggestedCategory =
        catAnswer?.type === 'choice' ? catAnswer.choice : 'other';
      const categoryConfidence =
        catAnswer?.type === 'choice' ? catAnswer.confidence : 0;
      const categoryProbabilities =
        catAnswer?.type === 'choice' ? catAnswer.probabilities : {};

      const sharedProbability =
        sharedAnswer?.type === 'noul' ? sharedAnswer.noul : 0.5;
      const sharedConfidence =
        sharedAnswer?.type === 'noul' ? sharedAnswer.confidence : 0.5;

      let reviewLevelIndex = 0;
      let reviewNormalizedScore = 0;
      let reviewLevelLabel = reviewCriteria[0];
      if (reviewAnswer?.type === 'score') {
        reviewNormalizedScore = reviewAnswer.score / (reviewCriteria.length - 1);
        const topEntry = Object.entries(reviewAnswer.probabilities).sort(([, a], [, b]) => b - a)[0]?.[0];
        reviewLevelIndex = topEntry ? Number(topEntry) : Math.round(reviewAnswer.score);
        reviewLevelLabel =
          (topEntry ? reviewAnswer.legend[topEntry] : undefined) ??
          reviewCriteria[reviewLevelIndex] ??
          reviewCriteria[0];
      }

      return res.json({
        suggestedCategory,
        categoryConfidence,
        categoryProbabilities,
        isSharedGroupExpense: sharedProbability >= 0.5,
        sharedProbability,
        sharedConfidence,
        reviewLevelIndex,
        reviewLevelLabel,
        reviewNormalizedScore,
      });
    } catch (err: unknown) {
      const status =
        typeof err === 'object' && err !== null && 'status' in err && typeof (err as { status: unknown }).status === 'number'
          ? (err as { status: number }).status
          : 502;
      const message = err instanceof Error ? err.message : 'Failed to analyze expense with Gemini Decisions API.';
      console.error('Decisions API error:', err);
      return res.status(status >= 400 && status < 600 ? status : 502).json({ error: message });
    }
  });

  app.post('/api/ai/stop-suggestions', async (req: Request, res: Response) => {
    const clients = getGeminiClients();
    if (!clients) {
      return res.status(503).json({
        error: 'GEMINI_API_KEY is not configured on the server. Add it in Settings > Secrets to enable AI Stop Suggestions.',
      });
    }

    const { stopName, prevStopName, travelMode, tripName } = req.body ?? {};
    if (typeof stopName !== 'string' || stopName.trim().length === 0 || stopName.trim().length > 120) {
      return res.status(400).json({ error: 'Please provide a valid stop name.' });
    }

    const legText =
      typeof prevStopName === 'string' && prevStopName.trim().length > 0
        ? `Traveling from ${prevStopName.trim()} to ${stopName.trim()} by ${typeof travelMode === 'string' ? travelMode : 'car'}.`
        : `Starting or visiting ${stopName.trim()}.`;

    try {
      const response = await clients.ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: `Trip: ${typeof tripName === 'string' ? tripName.trim() : 'Group Trip'}. Stop: ${stopName.trim()}. ${legText} Give 3 concise places to visit, 3 iconic local dishes/food items to try, 1 practical group travel tip, and an estimated travel duration for the leg (or "Starting hub" if origin).`,
        config: {
          systemInstruction:
            'You are a concise travel curator for group trips. Keep each item crisp (under 10 words per place/food). Do not include any currency or expense math.',
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              stopName: { type: Type.STRING },
              placesToVisit: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
              },
              localFood: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
              },
              travelTip: { type: Type.STRING },
              estimatedLegDuration: { type: Type.STRING },
            },
            required: ['stopName', 'placesToVisit', 'localFood', 'travelTip', 'estimatedLegDuration'],
          },
        },
      });

      const raw = (response.text ?? '{}').trim();
      const parsed = JSON.parse(raw);
      return res.json(parsed);
    } catch (err: unknown) {
      const status =
        typeof err === 'object' && err !== null && 'status' in err && typeof (err as { status: unknown }).status === 'number'
          ? (err as { status: number }).status
          : 502;
      const message = err instanceof Error ? err.message : 'Failed to generate stop suggestions.';
      console.error('Stop suggestions API error:', err);
      return res.status(status >= 400 && status < 600 ? status : 502).json({ error: message });
    }
  });

  if (process.env.NODE_ENV !== 'production') {
    const hmrDisabled = process.env.DISABLE_HMR === 'true';
    const vite = await createViteServer({
      server: hmrDisabled
        ? { middlewareMode: true, hmr: false, ws: false }
        : { middlewareMode: true, ws: { server: httpServer } },
      appType: 'spa',
    });

    if (hmrDisabled) {
      app.get('/@vite/client', async (_req: Request, res: Response, next) => {
        try {
          const transformed = await vite.transformRequest('/@vite/client');
          if (!transformed) {
            return next();
          }
          const patched = transformed.code.replace(
            'transport.connect(createHMRHandler(handleMessage));',
            '/* HMR disabled */',
          );
          res.type('application/javascript').send(patched);
        } catch (err) {
          next(err);
        }
      });
    }

    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`TripSplit server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
