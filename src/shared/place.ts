// A place: what every list can be narrowed to (decision 2218). It is a repository on GitHub, a project in Azure DevOps with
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

/** One repository of a project in Azure DevOps, which is less than a place. */
export const repositoryIn = (project: Place, name: string): Place => ({
  id: `${project.id}/${name}`.toLowerCase(),
  name,
});

/**
 * Whether a repository is in a place: it is the place, or one of a project's in Azure DevOps. One there whose project
 * isn't known, which has only its organization before it, may be.
 */
export function isIn(repository: string, { id }: Place): boolean {
  if (repository === id) return true;
  const [host, organization, ...rest] = repository.split("/");
  if (host !== "dev.azure.com") return false;
  return rest.length === 1 ? id.startsWith(`${host}/${organization}/`) : repository.startsWith(`${id}/`);
}

/** The repository a cloud session works in: `owner/name` on GitHub, or `dev.azure.com/organization/project/name`. */
export function repositoryInCloud(repository: string): Place {
  const [first = "", second = "", project, name] = repository.split("/");
  return project === undefined || name === undefined
    ? onGitHub(first, second)
    : repositoryIn(inAzure(second, project), name);
}

/** With its owner, organization or folder before it, for one whose name another place has too. */
export const fullName = ({ id, name }: Place): string => `${id.split(/[\\/]/).at(-2)}/${name}`;

/** A place on GitHub as `owner/repository`; null for one that isn't there. */
export const gitHubName = ({ id }: Place): string | null =>
  id.startsWith("github.com/") ? id.slice("github.com/".length) : null;
