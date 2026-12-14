import localFont from "next/font/local";

export const montserrat = localFont({
  src: [
    {
      path: "../assets/fonts/Montserrat-Regular-Latin.woff2",
      weight: "100 900",
      style: "normal",
    },
    {
      path: "../assets/fonts/Montserrat-Italic-Latin.woff2",
      weight: "100 900",
      style: "italic",
    },
  ],
  display: "swap",
  fallback: ["sans-serif"],
});
