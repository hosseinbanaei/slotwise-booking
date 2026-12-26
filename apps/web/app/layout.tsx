import type { Metadata, Viewport } from "next";
import "@fontsource-variable/bricolage-grotesque";
import "@fontsource-variable/instrument-sans";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "Slotwise: appointment booking for clinics, salons and studios", template: "%s | Slotwise" },
  description: "Online booking, a shared team calendar and billing for appointment-based businesses. Two people can never get the same slot.",
};
export const viewport: Viewport = { themeColor: "#17203a" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
