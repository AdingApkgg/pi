import { getSupportedEfforts } from "@oh-my-pi/pi-catalog/model-thinking";
import type { Model } from "@oh-my-pi/pi-catalog/types";
import type { ModelInfo } from "../shared/types";

/** Flattens a catalog `Model` into the JSON-safe shape the browser consumes. */
export function describeModel(model: Model): ModelInfo {
  return {
    provider: String(model.provider),
    id: model.id,
    name: model.name,
    api: String(model.api),
    reasoning: model.reasoning,
    input: [...model.input],
    contextWindow: model.contextWindow ?? 0,
    maxTokens: model.maxTokens ?? 0,
    cost: {
      input: model.cost.input,
      output: model.cost.output,
      cacheRead: model.cost.cacheRead,
      cacheWrite: model.cost.cacheWrite,
    },
    thinkingLevels: getSupportedEfforts(model).map(String),
  };
}

export function describeModels(models: readonly Model[]): ModelInfo[] {
  return models.map(describeModel);
}
