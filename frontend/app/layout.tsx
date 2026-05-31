import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Stellar DAO | Testnet",
  description: "On-Chain DAO Proposal & Voting System on Stellar Soroban",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
