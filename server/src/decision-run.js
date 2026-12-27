// Read a published run only. Never execute page text, send workspace
// credentials to GitHub or follow redirects to a different repository.
export async function readPublicRun(url, request = fetch) {
  const match = /^https:\/\/github\.com\/([\w.-]+)\/([\w.-]+)\/actions\/runs\/([1-9]\d*)\/?$/.exec(url);
  if (!match || match.slice(1, 3).some((s) => /^\.+$/.test(s)))
    throw Error('Paste a public GitHub Actions run URL.');
  const [, owner, repo, id] = match;
  const reference = 'https://github.com/' + owner + '/' + repo + '/actions/runs/' + id;
  let data;
  try {
    const res = await request('https://api.github.com/repos/' + owner + '/' + repo + '/actions/runs/' + id, {
      redirect: 'error',
      signal: AbortSignal.timeout(8000),
      headers: { Accept: 'application/vnd.github+json' },
    });
    if (!res.ok) throw Error();
    data = await res.json();
  } catch {
    throw Error('Cannot read this public run. Check its URL or try again later.');
  }
  if (
    String(data?.id) !== id ||
    data.html_url?.toLowerCase() !== reference.toLowerCase() ||
    !/^[a-f0-9]{40}$/i.test(data.head_sha) ||
    !Number.isFinite(Date.parse(data.updated_at))
  )
    throw Error('The run returned incomplete or mismatched details.');
  if (data.status !== 'completed' || !['success', 'failure'].includes(data.conclusion))
    throw Error('Choose a completed run with a success or failure result.');
  return {
    reference,
    provider: 'github',
    result: data.conclusion === 'success' ? 'pass' : 'fail',
    label: String(data.name || 'Workflow').slice(0, 200),
    commit: data.head_sha,
    runAt: data.updated_at,
  };
}
