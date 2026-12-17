// Genera src/data/projects.json a partir de los repositorios de GitHub.
//
// Qué se publica:
//   - Repos públicos con código (sin forks, archivados ni vacíos), salvo los que
//     tengan el topic "no-portfolio".
//   - Repos privados SOLO si tienen el topic "portfolio". Nunca se enlaza su código.
import { writeFile } from "node:fs/promises"

const USER = process.env.PORTFOLIO_USER || "cris-cadavid"
const TOKEN = process.env.GITHUB_TOKEN
const SELF = "minimalist-portfolio-json"
const MAX_PROJECTS = 9
const ACTIVE_DAYS = 180
const OUTPUT = new URL("../src/data/projects.json", import.meta.url)

if (!TOKEN) throw new Error("Falta la variable de entorno GITHUB_TOKEN")

const QUERY = `
  query ($user: String!, $cursor: String) {
    user(login: $user) {
      repositories(first: 50, after: $cursor, ownerAffiliations: OWNER,
                   orderBy: { field: PUSHED_AT, direction: DESC }) {
        pageInfo { hasNextPage endCursor }
        nodes {
          name url description homepageUrl pushedAt
          isPrivate isFork isArchived isEmpty
          languages(first: 4, orderBy: { field: SIZE, direction: DESC }) { nodes { name } }
          repositoryTopics(first: 20) { nodes { topic { name } } }
          readme: object(expression: "HEAD:README.md") { ... on Blob { text } }
        }
      }
    }
  }`

async function fetchRepos() {
  const repos = []
  let cursor = null
  do {
    const res = await fetch("https://api.github.com/graphql", {
      method: "POST",
      headers: { Authorization: `Bearer ${TOKEN}`, "User-Agent": "portfolio-sync" },
      body: JSON.stringify({ query: QUERY, variables: { user: USER, cursor } }),
    })
    if (!res.ok) throw new Error(`GitHub respondió ${res.status}`)
    const { data, errors } = await res.json()
    // Ante cualquier error se aborta: es mejor conservar los datos anteriores.
    if (errors?.length) throw new Error(errors.map((e) => e.message).join("; "))
    const page = data.user.repositories
    repos.push(...page.nodes)
    cursor = page.pageInfo.hasNextPage ? page.pageInfo.endCursor : null
  } while (cursor)
  return repos
}

const topicsOf = (repo) => repo.repositoryTopics.nodes.map((n) => n.topic.name)

function isPublishable(repo) {
  const topics = topicsOf(repo)
  if (repo.name === SELF || topics.includes("no-portfolio")) return false
  if (repo.isPrivate && !topics.includes("portfolio")) return false
  return !repo.isFork && !repo.isArchived && !repo.isEmpty && repo.languages.nodes.length > 0
}

// Primer párrafo de texto del README, sin formato Markdown.
function summaryFrom(readme) {
  const paragraph = (readme ?? "")
    .replace(/\r/g, "")
    .replace(/```[\s\S]*?```/g, "")
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .find((p) => p && !/^(#|<|!\[|\[!|[-*+] |\||>|\d+\. |---)/.test(p))
  if (!paragraph) return ""
  const text = paragraph
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/[*`]/g, "")
    .replace(/\s+/g, " ")
  if (text.length <= 160) return text
  const cut = text.slice(0, 160)
  const sentence = cut.lastIndexOf(". ")
  return sentence > 40 ? cut.slice(0, sentence + 1) : cut.slice(0, cut.lastIndexOf(" ")) + "…"
}

const titleFrom = (name) =>
  name
    .split(/[-_]+/)
    .map((w) => (/^(saas|crm|api|ai|cli|lms)$/i.test(w) ? (w.toLowerCase() === "saas" ? "SaaS" : w.toUpperCase()) : w.charAt(0).toUpperCase() + w.slice(1)))
    .join(" ")

const isWebUrl = (url) => /^https?:\/\//i.test(url ?? "")

function toProject(repo) {
  const homepage = isWebUrl(repo.homepageUrl) ? repo.homepageUrl : ""
  const github = repo.isPrivate ? "" : repo.url
  return {
    name: titleFrom(repo.name),
    isActive: Date.now() - Date.parse(repo.pushedAt) < ACTIVE_DAYS * 86_400_000,
    // En repos privados no se usa el README: podría contener datos internos.
    description: repo.description || (repo.isPrivate ? "" : summaryFrom(repo.readme?.text)),
    highlights: repo.languages.nodes.map((l) => l.name),
    url: homepage || github,
    github,
  }
}

const projects = (await fetchRepos()).filter(isPublishable).slice(0, MAX_PROJECTS).map(toProject)
await writeFile(OUTPUT, JSON.stringify(projects, null, 2) + "\n")
console.log(`${projects.length} proyectos: ${projects.map((p) => p.name).join(", ")}`)
