import type { Recipe, RecipeData } from './model'

// Called after confirmation: neither sources nor checklist may have changed while waiting.
export function shoppingSelectionStillEligible(initial: RecipeData, current: RecipeData, selected: Recipe[]): boolean {
  return JSON.stringify(initial.shopping) === JSON.stringify(current.shopping) && selected.every(recipe =>
    !current.meta[recipe.id]?.idea && !current.meta[recipe.id]?.archived &&
    current.recipes.some(item => item.id === recipe.id && JSON.stringify(item) === JSON.stringify(recipe)) &&
    !current.shopping?.sources?.some(source => source.id === recipe.id))
}
