"use client";

import dynamic from "next/dynamic";

// ssr:false Server Component mein allowed nahi hai, isliye ye chhota client wrapper hai.
// Ultron localStorage aur mic use karta hai, to ye sirf browser mein chalna chahiye.
const Ultron = dynamic(() => import("./Ultron"), {
  ssr: false,
  loading: () => <div className="boot">ULTRON</div>,
});

export default function UltronLoader() {
  return <Ultron />;
}
