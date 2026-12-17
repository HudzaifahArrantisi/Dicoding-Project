const workflow = "analysis-pipeline.yml";

export async function dispatchAnalysisAction(stage: "draft" | "train", runId: string): Promise<void> {
  const token = process.env.GITHUB_ACTIONS_TOKEN?.trim();
  const repository = process.env.GITHUB_ACTIONS_REPOSITORY?.trim();
  if (!token || !repository || !/^[\w.-]+\/[\w.-]+$/.test(repository)) {
    console.error("[ANALYSIS] Konfigurasi pipeline analisis (GITHUB_ACTIONS_TOKEN/REPOSITORY) tidak lengkap pada API Worker.");
    throw new Error("Layanan pipeline analisis sedang tidak tersedia. Silakan hubungi administrator.");
  }
  const response = await fetch(`https://api.github.com/repos/${repository}/actions/workflows/${workflow}/dispatches`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: "application/vnd.github+json",
      "Content-Type": "application/json",
      "User-Agent": "daisuki-api",
      "X-GitHub-Api-Version": "2022-11-28",
    },
    body: JSON.stringify({ ref: "main", inputs: { stage, run_id: runId } }),
  });
  if (!response.ok) {
    console.error(`[ANALYSIS] Pipeline dispatch ditolak dengan HTTP ${response.status}`);
    throw new Error("Permintaan analisis sedang tidak dapat diproses. Silakan coba lagi sebentar.");
  }
}
