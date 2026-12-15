export const LOOKS = [
  { id: "day", name: "Day" },
  { id: "garden", name: "Garden" },
  { id: "evening", name: "Evening" },
] as const;
export const SCREENS = [
  { id: "learn", name: "Slide" },
  { id: "map", name: "Course map" },
  { id: "chat", name: "Chat" },
  { id: "home", name: "Courses" },
  { id: "parts", name: "Parts" },
] as const;
export type Look = (typeof LOOKS)[number]["id"];
export type Screen = (typeof SCREENS)[number]["id"];
