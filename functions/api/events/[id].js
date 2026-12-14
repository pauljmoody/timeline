function isAuthorized(request, env) {
  if (!env.TIMELINE_PASSWORD) return false;
  return request.headers.get('x-timeline-password') === env.TIMELINE_PASSWORD;
}

function json(value, status = 200) {
  return new Response(JSON.stringify(value), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }
  });
}

export async function onRequestDelete(context) {
  const { request, env, params } = context;
  if (!isAuthorized(request, env)) return json({ error: 'Unauthorized' }, 401);
  if (!params.id) return json({ error: 'Event ID is required' }, 400);

  try {
    await env.COMMONPLACE_DB.prepare('DELETE FROM events WHERE id = ?').bind(params.id).run();
  } catch (error) {
    const message = [error?.message, error?.cause?.message].filter(Boolean).join(' ');
    if (message.includes('Place is referenced by other entries')) {
      return json({ error: 'Place is referenced by other entries and cannot be deleted' }, 409);
    }
    throw error;
  }
  return json({ deleted: params.id });
}
