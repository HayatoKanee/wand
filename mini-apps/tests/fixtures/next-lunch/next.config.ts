import type { NextConfig } from "next";

export default {
  agentRules: false,
  ...(process.env.WAND_STANDALONE === "1" && { output: "standalone" }),
} satisfies NextConfig;
