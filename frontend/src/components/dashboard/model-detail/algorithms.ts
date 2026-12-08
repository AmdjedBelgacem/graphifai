/** Display names for the algorithm keys of backend/app/services/estimators.py. */
export const ALGO_NAMES: Record<string, string> = {
  auto: "AutoML", flaml: "AutoML", random_forest: "Random forest", extra_trees: "Extra trees",
  gradient_boosting: "Gradient boosting", hist_gradient_boosting: "Histogram boosting", xgboost: "XGBoost",
  lightgbm: "LightGBM", svm: "Support vector machine", knn: "k-nearest neighbours", neural_network: "Neural network",
  stacking: "Stacking", logistic_regression: "Logistic regression", naive_bayes: "Naive Bayes",
  linear_regression: "Linear regression", ridge: "Ridge", lasso: "Lasso", elastic_net: "Elastic net",
};

export function algoName(key?: string | null): string {
  if (!key) return "—";
  return ALGO_NAMES[key] ?? key.replace(/_/g, " ");
}
