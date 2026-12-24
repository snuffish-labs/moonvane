// Where a cloud session's repository is. Its name says it: `owner/name` on GitHub, or
// `dev.azure.com/<organization>/<project>/<repository>` on Azure DevOps (plan CA1).

const AZURE = "dev.azure.com/";

/** The name of a repository on Azure DevOps, as a cloud session's row keeps it. */
export const azureName = (r: { organization: string; project: string; repository: string }) =>
  `${AZURE}${r.organization}/${r.project}/${r.repository}`;

/** The place's name, as the window says it. */
export const cloudHost = (repository: string): "Azure DevOps" | "GitHub" =>
  repository.startsWith(AZURE) ? "Azure DevOps" : "GitHub";

/** Where a repository on Azure DevOps is cloned from, and its project's REST API. */
export function azureUrls(name: string): { clone: string; api: string } {
  const [organization = "", project = "", repository = ""] = name
    .slice(AZURE.length)
    .split("/")
    .map((part) => encodeURIComponent(part));
  const at = `https://${AZURE}${organization}/${project}`;
  return { clone: `${at}/_git/${repository}`, api: `${at}/_apis` };
}
