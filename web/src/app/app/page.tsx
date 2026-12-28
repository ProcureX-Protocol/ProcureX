import { Suspense } from "react";
import { SwiezApp } from "@/components/SwiezApp";

export default function AppPage() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-canvas" />}>
      <SwiezApp initialTab="explore" />
    </Suspense>
  );
}
