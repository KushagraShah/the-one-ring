import { emptyRecipes, parseRecipeData, type RecipeData } from './model'

const example = `# 🍲 Tofu rice bowl\n\nPortions: 4\n\n## Quick glance\n- Prepare tofu and vegetables.\n- Cook the rice and vegetables.\n- Divide into four portions.\n\n## Ingredients\n- 400 g tofu\n- 200 g rice\n- 300 g vegetables\n\n## Pantry\n- 10 g oil\n\n## Instructions\n1. Prepare the vegetables and tofu.\n2. Cook the rice and vegetables.\n3. Divide into four portions.\n\n## Notes\nFictional demo recipe.`

export function demoRecipes(): RecipeData {
  const examples = [
    { markdown: example, rotation: true, cuisines: ['Asian'] },
    { markdown: '# Tomato chickpea stew\n\n## Ingredients\n- 1 can chickpeas\n- 2 tomatoes\n\n## Instructions\n1. Simmer the tomatoes and chickpeas.', rotation: true, cuisines: ['Mediterranean'] },
    { markdown: '# Lemon pasta\n\n## Ingredients\n- 200 g pasta\n- 1 lemon\n\n## Instructions\n1. Cook pasta and toss with lemon.', rotation: false, cuisines: ['Mediterranean'] },
    { markdown: '# Mushroom toast\n\n## Ingredients\n- 2 slices bread\n- 200 g mushrooms\n\n## Instructions\n1. Cook mushrooms and serve on toast.', rotation: false, cuisines: [] },
    { markdown: '# Lentil idea', rotation: false, cuisines: ['Indian'], idea: true },
    { markdown: '# Roasted carrots', rotation: false, cuisines: ['Mediterranean'], archived: true },
  ]
  const recipes = examples.map(item => ({ id: crypto.randomUUID(), markdown: item.markdown }))
  return parseRecipeData(JSON.stringify({ ...emptyRecipes(), recipes, meta: Object.fromEntries(recipes.map((recipe, i) => [recipe.id, { idea: !!examples[i].idea, archived: !!examples[i].archived, rotation: examples[i].rotation, cuisines: examples[i].cuisines }])) }))
}
