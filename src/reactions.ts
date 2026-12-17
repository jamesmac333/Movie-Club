// The reactions members can leave on each other's reviews. Shared by the site and the server.
export const REACTIONS = [
  { emoji: "😂", label: "Funny" },
  { emoji: "❤️", label: "Love it" },
  { emoji: "🔥", label: "Spot on" },
  { emoji: "😱", label: "Shocked" }
] as const;

// Emoji to the usernames who left it
export type ReviewReactions = Record<string, string[]>;

export const isReaction = (value: unknown): value is string => REACTIONS.some((r) => r.emoji === value);

// Adds a member's reaction, or takes it back if it's already there. Returns a new object.
export function toggleReaction(reactions: ReviewReactions | undefined, emoji: string, username: string): ReviewReactions {
  const { [emoji]: current = [], ...others } = reactions || {};
  const next = current.includes(username) ? current.filter((u) => u !== username) : [...current, username];
  return next.length ? { ...others, [emoji]: next } : others;
}
