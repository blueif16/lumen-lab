// Who is using LearnEase: what the pages and the API share about the person (docs/design/accounts.md).
// The accounts work fills these in; the pages read them. Change them only together.
//
//   GET   /api/me                                       → Me (a guest is made on the first visit, so there is always someone)
//   POST  /api/account/signup { name, email, password } → Me | 400 or 409 ApiError
//   POST  /api/account/signin { email, password }       → Me | 401 ApiError
//   POST  /api/account/signout                          → 204 (a new guest after)
//   GET   /api/account/google?back=/path                → to Google, then back to /path signed in (or ?signin=failed)
//   PATCH /api/me { name?, avatar? }                    → Me

export interface Avatar {
  /** A CSS colour, from the set the pages offer. */
  color: string;
  /** A preset picture, later: there will be a few to choose from. null: the colour with their initial. */
  preset: string | null;
  /**
   * Their Google picture (an https address), when they signed in with Google. Shown in place of the colour and initial,
   * which stay underneath for when it doesn't load. Set only from Google, never through PATCH /api/me.
   */
  picture?: string | null;
}

export interface Me {
  id: string;
  /** Their name, or null for a guest who hasn't given one. */
  name: string | null;
  email: string | null;
  avatar: Avatar;
  /** Hasn't signed up. What a guest makes is theirs in this browser until they sign up and keep it. */
  guest: boolean;
}
