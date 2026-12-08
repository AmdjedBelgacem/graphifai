import { Sparkles } from "lucide-react";
import type { Chapter } from "../types";

const TRAIN = "/studio/models/train";
/** Said by the train-page steps when the page was reloaded or reopened: the stepper starts again at Data. */
const RESTART =
  "Not on screen: the train page starts again at **Data** when it's reopened, so this part isn't showing. Press Next to read on, or restart the chapter to follow along.";

export const train: Chapter = {
  id: "train",
  title: "Train a model",
  summary: "The Models list, then a real training run: data, target, inputs, every configuration option, and the result.",
  icon: Sparkles,
  minutes: 12,
  steps: [
    /* ───────────────────────────── The Models section ───────────────────────────── */
    {
      id: "intro",
      title: "Train a model",
      offerSample: "churn",
      body: [
        "In this chapter you train a real model, start to finish: pick the data, the column to predict and the columns to learn from, set the method, then **Train** and follow the run.",
        "It's easiest with the tutorial's sample: **Tutorial · Customer churn**, 2,400 made-up subscribers and whether they left (`churned`). If it isn't in this workspace yet, add it with the button below; it's analysed in about ten seconds.",
      ],
      tip: "Already have a dataset of your own? Use it instead: every step explains what to look for, whatever the data.",
    },
    {
      id: "open",
      title: "Open Models",
      target: "nav-models",
      mode: "do",
      until: { path: "/studio/models" },
      body: ["Click **Models** in the sidebar."],
      missing: "On a phone, Models is in the tab bar at the bottom. Press Next to open it.",
    },
    {
      id: "list",
      title: "The Models list",
      route: "/studio/models",
      target: "list-pane",
      body: [
        "Every model in the workspace, newest first. The number beside the title counts them; the search box filters by name, algorithm or the column it predicts.",
        "Retraining a model makes a new **version** and keeps the old ones; the model page lists them.",
      ],
      missing: "Below 1,024 px wide the list and the page take turns: the list shows when no model is open. Press Next.",
    },
    {
      id: "filter",
      title: "All, Live, Training, Failed",
      route: "/studio/models",
      target: "models-filter",
      body: ["Narrow the list:"],
      bullets: [
        "**All**: every model.",
        "**Live**: deployed models, the ones answering predictions (the radio icon).",
        "**Training**: still running or waiting for a worker. The list refreshes itself every 5 seconds while one runs.",
        "**Failed**: training stopped with an error; the model page says why.",
      ],
      missing: "The filter and the search appear once the workspace has a model. Press Next.",
    },
    {
      id: "rows",
      title: "What a row tells you",
      route: "/studio/models",
      target: "list-row",
      body: [
        "The model's name, a coloured dot and its state: the algorithm and version (`Random forest · v1`) once trained, **Training…** while it runs, **Training failed** if it stopped.",
        "The number on the right is its main test score: **F1 macro** for a category (0 to 1, higher is better) or **R²** for a number (1 is perfect, 0 is no better than guessing the average).",
      ],
      missing: "No models yet: you're about to train the first one. Press Next.",
    },
    {
      id: "index",
      title: "Nothing selected",
      route: "/studio/models",
      target: "models-index",
      body: [
        "With no model open, the main pane waits for a choice. Every model here is one reproducible pipeline, scored on rows it never saw while learning.",
      ],
      missing: "Below 1,024 px wide only the list shows until you open a model. Press Next.",
    },
    {
      id: "new",
      title: "Start a new model",
      route: "/studio/models",
      target: '[data-tour="models-train"], [data-tour="models-index-train"]',
      mode: "do",
      until: { path: TRAIN },
      permission: "train_models",
      body: [
        "Click **+** at the top of the list (or **Train a model** in the middle). The same form opens from the Overview and from a dataset's page, where the data is already chosen.",
      ],
      missing: "Training needs the “train models” permission (Owner, Admin or Modeler). Ask an admin, or press Next to look at the form anyway.",
    },

    /* ───────────────────────────── Step 1: Data ───────────────────────────── */
    {
      id: "header",
      title: "Four steps",
      route: TRAIN,
      target: "pane-tabs",
      body: [
        "Training takes four steps: **Data**, **Target**, **Inputs**, **Review**. Done steps get a tick; click one to go back to it. A step stays greyed out until the ones before it are filled.",
        "The title asks the step's question, and the line under it grows as you choose: the dataset (a link to it), then what the model predicts.",
      ],
    },
    {
      id: "header-actions",
      title: "Continue, Back, Train",
      route: TRAIN,
      target: "pane-actions",
      body: [
        "One button moves you on: **Continue** on the first three steps, **Train** on the last. **Back** returns one step. Once training has started they're replaced by **Open model**.",
        "On narrower windows the **Configuration** (the settings panel) hides behind the **Info** button here; on wide ones it stays docked on the right.",
      ],
    },
    {
      id: "datasets",
      title: "Which data?",
      route: TRAIN,
      target: "train-datasets",
      body: [
        "Every dataset of the workspace, with its state, file format and row count. A model learns from **one** analysed dataset; its columns come from the analysis.",
        "Only datasets marked **Ready** can be chosen: one still being analysed is greyed out. The first dataset is marked as chosen until you click another.",
      ],
      tip: "Cleaned a dataset in Prepare? Pick the prepared copy: the model remembers it, and its notebook replays the same cleaning steps.",
      missing: RESTART,
    },
    {
      id: "pick-dataset",
      title: "Choose the sample",
      route: TRAIN,
      needs: ["dataset"],
      target: '[data-tour="train-dataset-:dataset"]',
      mode: "do",
      until: { exists: "train-target" },
      body: [
        "Click **Tutorial · Customer churn** (or your own dataset). Clicking a row moves straight on to the next step; no need for Continue.",
        "Greyed out? It's still being analysed: reload the page in a few seconds and the tour picks up here.",
      ],
      missing:
        "The dataset isn't in this list yet. Reload the page in a few seconds (the tour picks up here), or press Next to read on.",
    },

    /* ───────────────────────────── Step 2: Target ───────────────────────────── */
    {
      id: "target-table",
      title: "What should it predict?",
      route: TRAIN,
      target: "train-target",
      body: [
        "One row per column, to choose the **target**: the column the model learns to predict. The search box on the right finds a column by name.",
      ],
      bullets: [
        "**Type**: Yes / no, Category, Number or Whole number. A category or yes / no becomes **classification**; a number with many values becomes **regression**.",
        "**Missing**: rows without a value. Rows with no target can't be learned from, so they're dropped.",
        "**Distinct**: different values, as a share of rows. Near 100% means every row differs: an identifier, never a target.",
        "**Typical values**: the commonest values and their share, or the average ± spread (on wide panes).",
      ],
      missing: RESTART,
    },
    {
      id: "pick-target",
      title: "Pick churned",
      route: TRAIN,
      target: "train-target",
      mode: "do",
      until: { exists: "train-inputs" },
      body: [
        "With the sample, click the **churned** row: yes or no, did the subscriber leave. With your own data, click the column you want to predict. This again moves on by itself, to Inputs.",
      ],
      missing: RESTART,
    },

    /* ───────────────────────────── Step 3: Inputs ───────────────────────────── */
    {
      id: "inputs",
      title: "What can it learn from?",
      route: TRAIN,
      target: "train-inputs",
      body: [
        "Every other column, with a tick for the ones the model may use. Click a row (or its box) to take a column out or put it back; **Select all** and **Select none** do it in one go.",
      ],
      bullets: [
        "**Role**: how training will read the column: Number, Category, Yes / no, Date, Free text, or **Left out** with the reason.",
        "**Missing**: empty cells. Training fills them for you (the median for numbers), so you don't have to clean them first.",
        "**Link to churned**: how strongly the column alone is tied to the target, 0 to 1 (Spearman for numbers, Cramér's V or the correlation ratio for categories). It's measured while you watch.",
      ],
      missing: RESTART,
    },
    {
      id: "identifier",
      title: "Why customer_id is left out",
      route: TRAIN,
      target: "train-input-customer_id",
      body: [
        "`customer_id` is marked **Left out: Identifier**. Every value is different, so it describes no customer, only labels one. A model that could see it would memorise “C100123 left” and learn nothing it can use on a new customer.",
        "Its box stays ticked and it's counted in “selected”, but training drops it anyway, along with columns that hold a single value or are empty.",
      ],
      tip: "Unticking it changes nothing for the model; it just makes the list say what will really be used.",
      missing: "No `customer_id` here (not the sample). Look for **Left out** in the Role column: the same rule applies. Press Next.",
    },
    {
      id: "links",
      title: "Reading the links",
      route: TRAIN,
      target: "train-inputs",
      body: [
        "A long bar means the column on its own already says a lot about the target. With the sample, expect **contract** and **tenure_months** near the top; **plan** and **region** should come out weak.",
        "A weak link doesn't mean useless: the model combines columns, and some only matter together. Leave columns in unless you have a reason (a leak, or a value you won't know at prediction time).",
      ],
      tip: "Only keep inputs you'll have when you predict. A column filled in after the event (say, “cancellation date”) makes a model look perfect in testing and useless in real use.",
      missing: RESTART,
    },
    {
      id: "leaks",
      title: "Possible leak",
      route: TRAIN,
      target: "train-leaks",
      body: [
        "A column tied to the target almost perfectly (a link of 0.98 or more) is flagged here. It's usually recorded after the fact, or is the answer in disguise. Untick it unless you're sure it's known before the outcome.",
      ],
      missing: "No possible leak was found in these columns, so there's no warning. Press Next.",
    },
    {
      id: "continue-review",
      title: "On to Review",
      route: TRAIN,
      target: "train-continue",
      mode: "do",
      until: { exists: "train-name" },
      body: ["Click **Continue** in the header."],
      missing: RESTART,
    },

    /* ───────────────────────────── Step 4: Review + Configuration ───────────────────────────── */
    {
      id: "name",
      title: "Name it",
      route: TRAIN,
      target: "train-name",
      body: [
        "Optional. Left empty, the model is called after the dataset (the grey text shows the name it will get). Name it after the question it answers, e.g. “Churn next quarter”, so the team knows which is which.",
      ],
      missing: RESTART,
    },
    {
      id: "config",
      title: "Configuration",
      route: TRAIN,
      prepare: "open-inspector",
      target: "inspector",
      placement: "left",
      body: [
        "Every training option lives in the **Configuration** panel, on every step. The defaults suit most tables; the next steps go through each one so you know when to change it.",
      ],
      missing: "The Configuration panel isn't open. Press Next; outside the tour it opens from the **Info** button in the header.",
    },
    {
      id: "config-plan",
      title: "Plan",
      route: TRAIN,
      prepare: "open-inspector",
      target: "train-config-plan",
      placement: "left",
      body: ["What training will do, worked out from your choices:"],
      bullets: [
        "**Strategy**: Binary classification (two values, like yes / no), Multi-class classification, Regression, or Forecast.",
        "**Scored by**: the main score, measured on the test rows: **F1, macro average** for classes (the F1 of each class, averaged, so a rare class counts as much as a common one) or **R²** for numbers.",
        "**Rows**, **Inputs** (columns ticked) and **File size**.",
      ],
      missing: "The Configuration panel isn't open. Press Next; outside the tour it opens from the **Info** button in the header.",
    },
    {
      id: "method",
      title: "Method: AutoML or one algorithm",
      route: TRAIN,
      prepare: "open-inspector",
      target: "train-method",
      placement: "left",
      bullets: [
        "**AutoML** (default): FLAML tries many algorithms and settings, each scored by cross-validation, then the winner is trained in the standard pipeline. If the search fails, it falls back to Random Forest.",
        "**Time budget** (AutoML): how long the search may run, 1 to 30 minutes (default 5). Longer finds better models on big or hard data; the result can vary slightly between runs.",
        "**Choose algorithm**: you name it; trained once, with sensible defaults. Fast and predictable.",
      ],
      body: ["Two ways to pick the model:"],
      tip: "For this tour, choose **Random Forest**: one model, trained once, so the run is short. AutoML at its 1-minute minimum also works: it compares several algorithms and can find a better one, but the run takes at least that minute plus evaluation.",
      missing: "The Configuration panel isn't open. Press Next; outside the tour it opens from the **Info** button in the header.",
    },
    {
      id: "method-switch",
      title: "Choose algorithm",
      route: TRAIN,
      prepare: "open-inspector",
      target: "train-method",
      placement: "left",
      mode: "do",
      until: { exists: "train-algorithm" },
      body: ["Click **Choose algorithm**. (To keep AutoML instead, drag its time budget to 1 min and press **Skip this step**.)"],
      missing: "The Configuration panel isn't open. Press Next; outside the tour it opens from the **Info** button in the header.",
    },
    {
      id: "algorithm",
      title: "The algorithm",
      route: TRAIN,
      prepare: "open-inspector",
      target: "train-algorithm",
      placement: "left",
      body: [
        "**Random Forest** is already chosen: leave it. The line under the list says what each algorithm does. Ones that can't handle this target are greyed out (for churn: Linear Regression, Ridge, Lasso, Elastic Net).",
      ],
      bullets: [
        "**Trees**: Random Forest, Extra Trees. Strong defaults, little tuning needed.",
        "**Boosting**: Gradient Boosting, Histogram Gradient Boosting, XGBoost, LightGBM. Often the most accurate on tables.",
        "**Linear**: Logistic Regression and the regressions. Simple and easy to read.",
        "**Others**: Support Vector Machine (slow past ~20k rows), k-Nearest Neighbours, Naive Bayes, Neural Network (MLP), Stacking (several models combined).",
      ],
      missing: "This shows with **Choose algorithm** (AutoML picks for you). Press Next.",
    },
    {
      id: "tune",
      title: "Tune settings",
      route: TRAIN,
      prepare: "open-inspector",
      target: "train-tune",
      placement: "left",
      body: [
        "Off by default. On, it searches the algorithm's settings (Optuna) instead of using the defaults. Each try is scored by cross-validation on the **training rows only**; the defaults are scored first and kept unless a try beats them. The test rows are never used, so the test score stays honest.",
      ],
      bullets: [
        "**Tries**: how many settings to test, 5 to 100 (default 30).",
        "**Time limit**: the search stops here even if tries remain (1 to 30 min). It's the same setting as AutoML's time budget.",
      ],
      tip: "Leave it off for the tour. Turn it on once you've settled on an algorithm and want the last few points of score.",
      missing: "Tuning shows with **Choose algorithm**, for algorithms that have settings to tune (not Linear Regression or Stacking). Press Next.",
    },
    {
      id: "test-rows",
      title: "Test rows",
      route: TRAIN,
      prepare: "open-inspector",
      target: "train-test-rows",
      placement: "left",
      body: [
        "The share of rows held out, 5 to 50% (default 20%). They're shuffled and **stratified** (each class keeps its share), set aside before training, and every score on the model page comes from them: rows the model never saw.",
        "The model is also cross-validated on the training rows (5 folds) to show how stable the score is, and compared with a **baseline** that always guesses the commonest class (or the average). A model must beat it to be worth anything.",
      ],
      tip: "More test rows give a steadier score but less to learn from. 20% suits a few thousand rows; with very few rows, 25–30% avoids a test score that rests on a handful of cases.",
      missing: "The Configuration panel isn't open. Press Next; outside the tour it opens from the **Info** button in the header.",
    },
    {
      id: "balance",
      title: "Class balance",
      route: TRAIN,
      prepare: "open-inspector",
      target: "train-balance",
      placement: "left",
      body: [
        "Nothing to set. When the rarest class is under 15% of rows, training weights the classes (class weights, or sample weights for algorithms without them) so the model doesn't just predict the common one. AutoML searches with the same weights.",
        "With a classification target, this section prints the rarest class's share. Under 15% it turns into a warning that says balancing will happen.",
      ],
      missing: "The Configuration panel isn't open. Press Next; outside the tour it opens from the **Info** button in the header.",
    },
    {
      id: "forecast",
      title: "Forecasting",
      route: TRAIN,
      prepare: "open-inspector",
      target: "train-forecast",
      placement: "left",
      body: [
        "For predicting a number forward in time. Leave **Date column** on **None (standard ML)** for the sample: it has no dates.",
      ],
      bullets: [
        "**Date column**: turns the model into a forecast. Tested on the latest rows, never shuffled ones; the target must be a number, one row per date.",
        "**Forecast horizon**: how many rows ahead (1–365; default 30). Other numbers are used through their value that many steps back.",
        "**Series column** (with a date): several series in one file (a store per row); one model, each series its own history.",
        "**Known ahead of time**: numbers you know for future dates (a holiday flag, a planned price). Every forecast must send them.",
      ],
      missing: "The Configuration panel isn't open. Press Next; outside the tour it opens from the **Info** button in the header.",
    },
    {
      id: "text-images",
      title: "Text and images",
      route: TRAIN,
      prepare: "open-inspector",
      target: "train-text-images",
      placement: "left",
      body: ["Only matters when the data has free text or pictures (the sample has neither):"],
      bullets: [
        "**Topics per text column**: Off (default) gives up to 200 word and word-pair weights per column; 1–50 folds them into that many topics, which helps with long, varied text and few rows.",
        "**Image columns**: colour, edge and layout features (fast), or **ResNet-18**, a network pretrained on ImageNet.",
        "**Text columns**: word weights or topics (fast), or **DistilBERT**, a pretrained transformer that reads meaning (slower).",
        "**Fine-tuning epochs** (with a network): 0–5. Above 0, the network's last block first trains on your target (up to 3,000 rows): better on unusual images or wording, slower.",
      ],
      missing: "The Configuration panel isn't open. Press Next; outside the tour it opens from the **Info** button in the header.",
    },
    {
      id: "fairness",
      title: "Fairness",
      route: TRAIN,
      prepare: "open-inspector",
      target: "train-fairness",
      placement: "left",
      body: [
        "Optional. With a **Group column** (for the sample, **region** would do) the model page shows the test scores for each of its values: accuracy, how often each group is predicted positive, and the gaps between groups. It can be a column you left out of the inputs. Not used for forecasts.",
      ],
      tip: "Use it whenever a model's decisions affect people: a model can be accurate overall and much worse for one group.",
      missing: "The Configuration panel isn't open. Press Next; outside the tour it opens from the **Info** button in the header.",
    },
    {
      id: "plan",
      title: "Check the plan",
      route: TRAIN,
      prepare: "close-inspector",
      target: "train-plan",
      body: [
        "Everything in one place before you start: data, target, strategy, method (with Random Forest: “Random Forest”; with AutoML: “AutoML, up to …”), test rows and the score. Forecast, fairness, text and network options appear only when set.",
        "If the algorithm can't do this kind of target, a warning shows here and training would refuse it.",
      ],
      missing: RESTART,
    },
    {
      id: "review-inputs",
      title: "Inputs",
      route: TRAIN,
      target: "train-review-inputs",
      body: [
        "The ticked columns. Identifiers still listed here (like `customer_id`) are dropped by training, as you saw.",
      ],
      missing: RESTART,
    },

    /* ───────────────────────────── Train and follow the run ───────────────────────────── */
    {
      id: "train",
      title: "Train",
      route: TRAIN,
      prepare: "close-inspector",
      target: "train-submit",
      mode: "do",
      until: { exists: "train-progress" },
      permission: "train_models",
      body: [
        "Click **Train**. The run starts in the background on a worker: it creates a new model in the workspace (yours to delete later).",
      ],
      missing:
        "The **Train** button shows on the Review step, for people with the “train models” permission. Press Next to read on without training.",
    },
    {
      id: "progress",
      title: "Training progress",
      route: TRAIN,
      target: "train-progress",
      body: [
        "Training has started on a worker, in the background: you can leave this page and nothing is lost. This section follows the run with a percentage and a bar.",
        "When the live feed reaches your browser it names each stage: loading the data, building the pipeline, the search (AutoML) or tuning, cross-validating, training, evaluating on the test rows, SHAP explanations, then **Training complete**. With AutoML the percentage can step back once, when the search hands over to cross-validation.",
      ],
      tip: "If it says **Reconnecting…** and stays at 0%, the live feed isn't reaching your browser; training goes on regardless. The Models list and the model page show its real state.",
      missing: "Training hasn't started from this page (the step was skipped). Press Next.",
    },
    {
      id: "progress-list",
      title: "In the list, too",
      route: TRAIN,
      target: "list-pane",
      body: [
        "The new model is at the top of the list, marked **Training…**, and turns into its algorithm, version and score when it's done. The list refreshes by itself while something trains. Random Forest is quick on the sample; AutoML takes up to its time budget, plus evaluation.",
      ],
      missing: "Below 1,024 px wide the list is hidden on this page. Press Next.",
    },
    {
      id: "open-model",
      title: "Open the model",
      route: TRAIN,
      target: "train-open-model",
      mode: "do",
      until: { path: "/studio/models/*", except: [TRAIN] },
      body: ["Click **Open model** in the header. You don't have to wait for the run to finish."],
      missing: "**Open model** appears once training has started from this page. Press Next; your models are in the Models list.",
    },
    {
      id: "done",
      title: "Your model",
      target: '[data-tour="model-training-notice"], [data-tour="model-summary"]',
      missing: "No model page is open (the previous step was skipped). Your model is in the Models list. Press Next.",
      body: [
        "This is the model's page. While it trains, it says so and updates by itself; when it's done, it shows the test score against the baseline, the tabs **Performance**, **Explain**, **Deploy**, **Monitoring**, **Schedule** and **Versions**, and its facts in the inspector.",
        "The next chapter reads all of it: what the scores mean, which columns matter and why, and how to try the model on one customer.",
      ],
    },
  ],
};
