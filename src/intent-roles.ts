// Semantic class descriptions for the same local encoder as dish ranking.
// No catalogue entities, case IDs, user amounts or prescribed replies.
export const roles = {
  restriction: [
    "Eating this ingredient causes an adverse physical reaction.",
    "I have a food intolerance or an allergy to this ingredient.",
    "I must avoid this ingredient for my health.",
    "This ingredient triggers symptoms such as itching, swelling or a skin rash.",
  ],
  spending: [
    "The cost of the whole meal must stay within this amount.",
    "This amount is the most money available to spend.",
    "The bill cannot exceed my financial limit.",
    "My spending allowance for the food is this amount.",
  ],
  serving: [
    "I want several servings of this dish.",
    "Bring a portion of food for each person.",
    "I would like to add this dish to my order.",
    "I want food containing this ingredient.",
  ],
  other: [
    "The delivery time is measured in minutes.",
    "Find a restaurant by name or address.",
    "I am looking for a highly rated restaurant.",
    "I have a preference about the taste and spice level.",
  ],
} as const;
export type Role = keyof typeof roles;
