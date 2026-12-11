import type { Metadata } from "next";
import Image from "next/image";
import { posts } from "../posts";

const post = posts.find((entry) => entry.slug === "agentic-iam-digest-2026-12-10")!;
const url = `https://agentaction.dev/blog/${post.slug}`;
const sources = {
  openid: "https://openid.net/securing-ai-agents-mcp-interoperability-results-at-gartner/",
  dashboard: "https://openid.github.io/cg-ai-identity-management/gartner-dec-2026/",
  anthropic: "https://claude.com/resources/articles/workload-authorization-grant",
  accept: "https://platform.claude.com/docs/en/managed-agents/accept-workload-authorization-grants",
  draft: "https://datatracker.ietf.org/doc/html/draft-carleton-workload-authz-grant-02",
  immuta: "https://www.immuta.com/press-releases/immuta-introduces-autonomous-authorization",
  research: "https://arxiv.org/abs/2612.08592v1",
  paper: "https://arxiv.org/html/2612.08592v1",
};

export const metadata: Metadata = {
  title: post.title,
  description: post.description,
  alternates: { canonical: url },
  openGraph: { title: post.title, description: post.description, type: "article", url, publishedTime: post.date, authors: ["AgentAction"], images: [{ url: post.image, alt: post.imageAlt }] },
  twitter: { card: "summary_large_image", title: post.title, description: post.description, images: [post.image] },
};

export default function Digest() {
  const structuredData = {
    "@context": "https://schema.org", "@type": "BlogPosting", headline: post.title,
    description: post.description, datePublished: post.date, dateModified: post.date,
    author: { "@type": "Organization", name: "AgentAction", url: "https://agentaction.dev" },
    publisher: { "@id": "https://agentaction.dev/#organization" },
    image: `https://agentaction.dev${post.image}`, mainEntityOfPage: url,
  };
  return <main id="blog-content" className="blog-article">
    <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(structuredData) }} />
    <a href="/blog" className="blog-back">All posts</a>
    <article>
      <header className="blog-article-header">
        <p className="eyebrow">Agentic IAM digest / Issue {post.issue}</p>
        <h1>What does<br />the test prove?</h1>
        <p className="blog-deck">Agentic IAM digest · {post.window}. Independent implementations are connecting through shared identity standards. New products also move authority into credentials and data-platform roles. Each development needs evidence matched to the boundary it protects.</p>
        <div className="blog-byline"><span>By AgentAction</span><span>Published <time dateTime={post.date}>December 11, 2026</time></span><span>3 minute read</span></div>
      </header>
      <figure className="blog-hero">
        <Image src={post.image} alt={post.imageAlt} width={1672} height={941} unoptimized priority sizes="(max-width: 1100px) 100vw, 1100px" />
        <figcaption>The inspection covers one connection. Other paths need their own evidence. AI-generated editorial illustration.</figcaption>
      </figure>
      <div className="blog-body">
        <nav className="blog-contents" aria-label="In this digest"><a href="#new">What changed</a><a href="#research">Research signals</a><a href="#vector">Longer-term vector</a><a href="#watch">What to watch</a></nav>
        <div className="blog-callout"><p>A successful identity exchange shows that two systems can recognize each other. A denied action shows that a policy held at one boundary. A completed job needs evidence of its effects. Teams need all three kinds of evidence, with a clear account of what each test covered.</p></div>

        <section id="new" aria-labelledby="new-title">
          <p className="eyebrow">01 / What changed</p><h2 id="new-title">Follow the claim to its evidence</h2>
          <h3>December 8 · OpenID publishes results from independent MCP implementations</h3>
          <p>The OpenID Foundation reported that 32 implementations demonstrated interoperability on at least one of three security flows; 16 demonstrated all three. The tests covered OAuth access to MCP servers, client identification through metadata documents, and Enterprise-Managed Authorization, which lets an enterprise identity provider govern access to an external MCP server.</p>
          <p>The public dashboard connects successful implementations to the flows they demonstrated with an independent counterpart. It explicitly distinguishes these results from certification. That makes it useful evidence for an integration decision: start with the flow, roles, and counterpart tested, then check whether those match the connection you plan to deploy.</p>
          <p className="blog-source"><a href={sources.openid}>OpenID Foundation interoperability results · December 8</a><br /><a href={sources.dashboard}>Implementation evidence and test-log dashboard</a></p>

          <h3>December 8 · Anthropic adds agent-specific access through workload grants</h3>
          <p>Anthropic introduced Workload Authorization Grant support in public beta for Claude Tag and private beta for Claude Managed Agents. Each agent receives a short-lived credential that an authorization server can exchange for scoped access, reducing reliance on a shared stored key. The mechanism is still an individual IETF draft.</p>
          <p>The receiving service has work to do. Anthropic’s Managed Agents documentation requires the authorization server to apply the customer’s policy to the particular agent and requested scopes. Trusting an issuer alone could give every agent in that organization access. The MCP server must also validate the resulting access token. These checks turn a recognized agent identity into a bounded permission.</p>
          <p className="blog-source"><a href={sources.anthropic}>Anthropic beta announcement · December 8</a><br /><a href={sources.accept}>Managed Agents grant acceptance and policy checks</a><br /><a href={sources.draft}>Workload Authorization Grant · individual draft 02</a></p>

          <h3>December 8 · Immuta separates delegated data access from its preview connection layer</h3>
          <p>Immuta announced Autonomous Authorization for agents working with enterprise data. Its Agentic on-behalf-of mechanism creates a temporary role based on the person’s permitted access, with enforcement in the data platform. Dynamic Review Flows can decide routine access requests by rule and route exceptions to a person.</p>
          <p>Agentic on-behalf-of access and Dynamic Review Flows are available now; Authorization Connect is in private preview. That split matters when planning an integration. A useful acceptance test follows a grant into the data platform, attempts a disallowed read, and checks what happens to the temporary role when the task ends.</p>
          <p className="blog-source"><a href={sources.immuta}>Immuta announcement and component availability · December 8</a></p>
        </section>

        <section id="research" aria-labelledby="research-title">
          <p className="eyebrow">02 / Research signals</p><h2 id="research-title">Permission scores need a clear denominator</h2>
          <p>A new preprint reviews 18 permission-control studies, 11 of them peer-reviewed. It distinguishes the permissions a system grants, what the user authorizes, what the task needs, and what the agent actually exercises. These sets answer different questions: a run can avoid misuse while leaving excessive authority available for another action.</p>
          <p>The authors also show why headline rates are hard to compare. Some tests count proposed calls, others count completed effects, and others judge a whole trajectory. Whether the agent was shown the policy can change what a failure means. The proposed PermProbe protocol addresses these differences with explicit scope conditions, permission probing, and repeated scenarios. Its statistical behavior is explored through calibrated simulations; the paper is a synthesis of reported experiments, rather than a new production comparison of every system surveyed.</p>
          <p className="blog-source"><a href={sources.research}>Evaluating Permission Control in LLM Agents · preprint v1</a><br /><a href={sources.paper}>Full paper · metric definitions and PermProbe simulations</a></p>
        </section>

        <section id="vector" aria-labelledby="vector-title">
          <p className="eyebrow">03 / Context and direction</p><h2 id="vector-title">Where this is heading</h2>
          <p>Our reading is that agent security reviews need a chain of specific claims. Show that the identity exchange works. Show that the receiving service rejects an action outside the approved scope. Then show what a permitted action changed. Evidence from one link helps investigate the next, but the links still need separate tests.</p>
          <p>This suggests a more useful procurement question: which statement about this deployment can the supplier demonstrate, and which part must our team verify? An interoperability log, a policy decision, and an observed outcome belong together in the review.</p>
        </section>

        <section id="watch" aria-labelledby="watch-title">
          <p className="eyebrow">04 / What to watch</p><h2 id="watch-title">Questions for an evidence review</h2>
          <ul>
            <li>Which identity flow and independent counterpart were actually tested?</li>
            <li>Does the receiving service apply policy to the agent, resource, and requested scope?</li>
            <li>Does the test count a proposed call, a permitted call, or an observed effect?</li>
            <li>What authority remains available after a successful run or an expired task?</li>
          </ul>
        </section>
        <div><p className="blog-source">Published by AgentAction, which develops controls for agent actions.</p><p><a href="/blog/agentic-iam-digest-2026-12-03">Previous issue (November 27–December 3)</a> · <a href="/blog">All digests</a></p></div>
      </div>
    </article>
  </main>;
}
