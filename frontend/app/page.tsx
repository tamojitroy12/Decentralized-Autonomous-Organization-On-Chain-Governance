"use client";

import { useState } from "react";
import WalletConnect from "@/components/WalletConnect";
import MainFeature from "@/components/MainFeature";

export default function Home() {
  const [publicKey, setPublicKey] = useState<string | null>(null);

  return (
    <main>
      <WalletConnect
        publicKey={publicKey}
        onConnect={(key) => setPublicKey(key)}
        onDisconnect={() => setPublicKey(null)}
      />
      <MainFeature publicKey={publicKey} />
    </main>
  );
}
