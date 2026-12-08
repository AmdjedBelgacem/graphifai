import type { Metadata } from "next";
import { Landing } from "@/components/landing/Landing";

export const metadata: Metadata = {
  title: { absolute: "Graphifai — data science, start to finish" },
  description:
    "Upload your data, see what is in it, train and compare models, explain every prediction and put the best one to work, with honest scores at every step.",
};

export default function HomePage() {
  return <Landing />;
}
