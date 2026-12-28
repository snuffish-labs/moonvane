// A place: what every list can be narrowed to (decision NNNN). It is a repository on GitHub, a project in Azure DevOps with
// all its repositories, or a folder's repository that is on neither.

/** `id` tells it apart from every other, whichever way its name is written; `name` is what to show. */
export type Place = { id: string; name: string };

export const onGitHub = (owner: string, name: string): Place => ({
  id: `github.com/${owner}/${name}`.toLowerCase(),
  name,
});
export const inAzure = (organization: string, project: string): Place => ({
  id: `dev.azure.com/${organization}/${project}`.toLowerCase(),
  name: project,
});

/** The place of an item, a discussion or a build. One on GitHub has `owner/repository` for its organization. */
export function placeOfItem({ organization, project }: { organization: string; project: string }): Place {
  const [owner = "", name] = organization.split("/");
  return name === undefined ? inAzure(organization, project) : onGitHub(owner, name);
}

export const placeOfPull = (pull: {
  host?: "github";
  organization: string;
  project: string;
  repository: string;
}): Place =>
  pull.host === "github" ? onGitHub(pull.organization, pull.repository) : inAzure(pull.organization, pull.project);

/** A place on GitHub as `owner/repository`; null for one that isn't there. */
export const gitHubName = ({ id }: Place): string | null =>
  id.startsWith("github.com/") ? id.slice("github.com/".length) : null;
