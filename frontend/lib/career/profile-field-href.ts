/** The one way to link to a box on the profile: the page opens its form there and puts the cursor in it. */
export const profileFieldHref = (key: string): string => `/student/profile?field=${encodeURIComponent(key)}`;
