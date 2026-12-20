'use client';

/* Shared blog editor and list used by the three Blogs dashboard pages. */
import { useState, useEffect, useId } from 'react';
import { collection, addDoc, deleteField, getDocs, query, where, updateDoc, deleteDoc, doc } from 'firebase/firestore';
import { useTranslations } from 'next-intl';
import { db } from '@/lib/firebase';
import { UserProfile } from '@/lib/auth';
import { normalizeRole } from '@/lib/role';
import LoadFailed from '@/components/dashboard/LoadFailed';
import { RoleLabel } from '@/lib/roleLabel';
import { readDraft, clearDraft, useDraftAutosave } from '@/lib/drafts';
import { safePhotoUrl } from '@/lib/sanitize';
import { refreshPublicPages } from '@/lib/spotlight';
import { notifyDecision } from '@/lib/notifyDecision';
import ImageUploader from '@/components/ImageUploader';
import styles from './BlogManager.module.css';
import { newestFirst } from '@/lib/dates';

/** Extra photos on one post (firestore.rules allows the same number). */
const MAX_POST_PHOTOS = 12;

/** The start of a text, ending in … only when something was left out. */
const shorten = (text: string, max: number) => (text.length > max ? `${text.slice(0, max).trim()}…` : text);

const photoLines = (text: string) => text.split('\n').map(safePhotoUrl).filter(Boolean);

interface BlogPost {
  id: string;
  title: string;
  content: string;
  excerpt: string;
  tags: string[];
  imageUrl?: string;
  images?: string[];
  authorId: string;
  authorName: string;
  authorRole: string;
  status: 'draft' | 'published' | 'pending_review';
  createdAt: string;
  likedBy?: string[];
}

export default function BlogManager({ user }: { user: UserProfile }) {
  const formId = useId();
  const t = useTranslations('BlogManager');

  const STATUS_LABELS: Record<string, { label: string; color: string }> = {
    published:      { label: t('statusPublished'), color: '#10b981' },
    draft:          { label: t('statusDraft'),      color: '#94a3b8' },
    pending_review: { label: t('statusPending'),    color: '#f59e0b' },
  };

  // Captured once, so "x days ago" doesn't change between renders.
  const [now] = useState(() => Date.now());
  const timeAgo = (iso: string) => {
    const days = Math.floor((now - new Date(iso).getTime()) / 86400000);
    if (days < 1) return t('today');
    if (days === 1) return t('yesterday');
    return t('daysAgo', { n: days });
  };

  const normRole   = normalizeRole(user.role);
  const isCurator  = normRole === 'curator' || normRole === 'vice_curator';
  const isImpact   = normRole === 'impact_officer';
  // Only curators/impact officers may publish directly, matches the
  // Firestore rule exactly, which has no way to verify initiative-lead
  // status server-side, so offering that shortcut here would just fail.
  const canPublishDirectly = isCurator || isImpact;
  // Curators and impact officers review everyone's posts (the rules let
  // both read, publish and remove any post); everyone else sees their own.
  const canReview  = isCurator || isImpact;

  const [posts, setPosts]       = useState<BlogPost[]>([]);
  const [loading, setLoading]   = useState(true);
  const [view, setView]         = useState<'list' | 'write' | 'edit'>('list');
  const [editId, setEditId]     = useState<string | null>(null);
  const [title, setTitle]       = useState('');
  const [content, setContent]   = useState('');
  const [excerpt, setExcerpt]   = useState('');
  const [tagsInput, setTagsInput] = useState('');
  const [imageUrl, setImageUrl] = useState('');
  // Newline-joined, the shape ImageUploader works with.
  const [images, setImages]     = useState('');
  const [status, setStatus]     = useState<BlogPost['status']>(canPublishDirectly ? 'published' : 'draft');
  const [saving, setSaving]     = useState(false);
  const [filter, setFilter]     = useState('all');
  const [restored, setRestored] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);

  // A new post's text is kept on this device until it is saved.
  const draftKey = `blog:${user.uid}`;
  type BlogDraft = { title: string; content: string; excerpt: string; tagsInput: string; imageUrl?: string; images?: string };
  useDraftAutosave(view === 'write' ? draftKey : null,
    { title, content, excerpt, tagsInput, imageUrl, images } satisfies BlogDraft,
    !title.trim() && !content.trim() && !excerpt.trim() && !tagsInput.trim() && !imageUrl && !images);

  const startWriting = () => {
    resetForm();
    const d = readDraft<BlogDraft>(draftKey);
    if (d) {
      setTitle(d.title || ''); setContent(d.content || '');
      setExcerpt(d.excerpt || ''); setTagsInput(d.tagsInput || '');
      setImageUrl(d.imageUrl || ''); setImages(d.images || '');
    }
    setRestored(!!d);
    setView('write');
  };

  const discardDraft = () => { clearDraft(draftKey); resetForm(); setRestored(false); };

  const fetchPosts = async () => {
    setLoading(true);
    setLoadFailed(false);
    try {
      const q = canReview
        ? collection(db, 'blogs')
        : query(collection(db, 'blogs'), where('authorId', '==', user.uid));
      const snap = await getDocs(q);
      const data = newestFirst(snap.docs.map(d => ({ id: d.id, ...d.data() } as BlogPost)));
      setPosts(data);
      return data;
    } catch (err) {
      console.error('[blogs] load failed', err);
      setLoadFailed(true);
    } finally {
      setLoading(false);
    }
  };

  // eslint-disable-next-line react-hooks/set-state-in-effect, react-hooks/exhaustive-deps -- load posts once on mount
  useEffect(() => { fetchPosts(); }, []);

  const resetForm = () => {
    setTitle(''); setContent(''); setExcerpt(''); setTagsInput('');
    setImageUrl(''); setImages('');
    setStatus(canPublishDirectly ? 'published' : 'draft');
    setEditId(null);
  };

  const openEdit = (post: BlogPost) => {
    setTitle(post.title); setContent(post.content);
    setExcerpt(post.excerpt || '');
    setTagsInput((post.tags || []).join(', '));
    setImageUrl(post.imageUrl || ''); setImages((post.images || []).join('\n'));
    setStatus(post.status); setEditId(post.id);
    setView('edit');
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !content.trim()) return;
    setSaving(true);
    try {
      // The Arabic comma (،) counts too: Arabic keyboards type it.
      // Within what firestore.rules accepts: 20 tags of up to 60 characters.
      const tags = tagsInput.split(/[,،]/).map(t => t.trim().slice(0, 60)).filter(Boolean).slice(0, 20);
      const autoExcerpt = excerpt.trim() || shorten(content.trim(), 160);
      const content_ = {
        title: title.trim(), content: content.trim(), excerpt: autoExcerpt,
        tags, status, imageUrl: safePhotoUrl(imageUrl), images: photoLines(images),
        updatedAt: new Date().toISOString(),
      };
      if (view === 'edit' && editId) {
        // Editing keeps the original author: a curator fixing someone's post
        // used to overwrite its author with themselves. Publishing it from
        // here dates it today, as the Publish button does.
        const before = posts.find(p => p.id === editId);
        const wasPublished = before?.status === 'published';
        const returned = canReview && before?.status === 'pending_review' && status === 'draft';
        await updateDoc(doc(db, 'blogs', editId), status === 'published' && !wasPublished
          ? { ...content_, createdAt: content_.updatedAt, ...(canReview ? { returnedAt: deleteField() } : {}) }
          : { ...content_, ...(returned ? { returnedAt: content_.updatedAt } : {}) });
        // Someone else's post decided from the editor: tell its author.
        if (canReview && (returned || (status === 'published' && !wasPublished))) notifyDecision({ kind: 'post', id: editId });
      } else {
        await addDoc(collection(db, 'blogs'), {
          ...content_,
          authorId: user.uid,
          authorName: user.displayName || user.email || 'Shaper',
          authorRole: normalizeRole(user.role) || 'shaper',
          createdAt: new Date().toISOString(),
          likedBy: [],
        });
        clearDraft(draftKey);
      }
      resetForm(); setView('list');
      if (canPublishDirectly) void refreshPublicPages();
      await fetchPosts();
    } catch (err) {
      console.error(err);
      alert(t('saveFailed'));
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id: string) => {
    if (!confirm(t('deleteConfirm'))) return;
    try {
      await deleteDoc(doc(db, 'blogs', id));
      setPosts(prev => prev.filter(p => p.id !== id));
      if (canPublishDirectly) void refreshPublicPages();
    } catch (err) {
      console.error(err);
      alert(t('deleteFailed'));
    }
  };

  const handleStatusChange = async (id: string, newStatus: BlogPost['status']) => {
    // A post's date is the day it goes public, not the day its draft was
    // started; this also replaces any date its author's browser sent.
    const now = new Date().toISOString();
    const change: Partial<BlogPost> = newStatus === 'published' ? { status: newStatus, createdAt: now } : { status: newStatus };
    // Noted on the post, so its author's Overview can show it came back.
    const returned = newStatus === 'draft' && posts.find(p => p.id === id)?.status === 'pending_review';
    try {
      await updateDoc(doc(db, 'blogs', id), { ...change, ...(returned ? { returnedAt: now } : newStatus === 'published' ? { returnedAt: deleteField() } : {}) });
      setPosts(prev => prev.map(p => p.id === id ? { ...p, ...change } : p));
      // The outcome of a review; taking down a live post isn't one.
      if (posts.find(p => p.id === id)?.status === 'pending_review') notifyDecision({ kind: 'post', id });
      void refreshPublicPages();
    } catch (err) {
      console.error(err);
      alert(t('statusUpdateFailed'));
    }
  };

  const filtered = posts.filter(p => filter === 'all' || p.status === filter);

  /* Write / Edit form */
  if (view === 'write' || view === 'edit') {
    return (
      <div className={styles.formPage}>
        <div className={styles.formHeader}>
          <button className={styles.backBtn} onClick={() => { setView('list'); resetForm(); }}>
            <svg className="flip-rtl" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><polyline points="15 18 9 12 15 6"/></svg>
            {t('back')}
          </button>
          <h1>{view === 'edit' ? t('editPostTitle') : t('newPostTitle')}</h1>
        </div>
        <form onSubmit={handleSave} className={styles.form}>
          {view === 'write' && restored && (
            <p className={styles.draftNote} role="status">
              {t('draftRestored')}
              <button type="button" onClick={discardDraft}>{t('draftDiscard')}</button>
            </p>
          )}
          <div className={styles.formGroup}>
            <label htmlFor={`${formId}-title`} className={styles.label}>{t('titleLabel')}</label>
            <input id={`${formId}-title`} className={styles.input} value={title} maxLength={300} onChange={e => setTitle(e.target.value)} placeholder={t('titlePlaceholder')} required />
          </div>
          <div className={styles.formGroup}>
            <label htmlFor={`${formId}-content`} className={styles.label}>{t('contentLabel')}</label>
            <textarea id={`${formId}-content`} className={styles.textarea} value={content} maxLength={100000} onChange={e => setContent(e.target.value)} placeholder={t('contentPlaceholder')} rows={14} required />
          </div>
          <div className={styles.formGroup}>
            <ImageUploader
              coverUrl={imageUrl}
              photos={images}
              onChange={(key, value) => (key === 'imageUrl' ? setImageUrl(value) : setImages(value))}
              uploadsOnly
              maxPhotos={MAX_POST_PHOTOS}
            />
          </div>
          <div className={styles.formRow}>
            <div className={styles.formGroup}>
              <label htmlFor={`${formId}-excerpt`} className={styles.label}>{t('excerptLabel')} <span className={styles.labelHint}>{t('excerptHint')}</span></label>
              <textarea id={`${formId}-excerpt`} className={styles.textarea} value={excerpt} maxLength={1000} onChange={e => setExcerpt(e.target.value)} placeholder={t('excerptPlaceholder')} rows={3} />
            </div>
            <div className={styles.formGroup}>
              <label htmlFor={`${formId}-tagsInput`} className={styles.label}>{t('tagsLabel')} <span className={styles.labelHint}>{t('tagsHint')}</span></label>
              <input id={`${formId}-tagsInput`} className={styles.input} value={tagsInput} maxLength={2000} onChange={e => setTagsInput(e.target.value)} placeholder={t('tagsPlaceholder')} />
              <label htmlFor={`${formId}-status`} className={styles.label} style={{ marginTop: '1.25rem' }}>{t('statusLabel')}</label>
              <select id={`${formId}-status`} className={styles.select} value={status} onChange={e => setStatus(e.target.value as BlogPost['status'])}>
                {canPublishDirectly && <option value="published">{t('statusPublished')}</option>}
                <option value="draft">{t('statusDraft')}</option>
                {/* A curator opening a post waiting for review sees that status too. */}
                {(!canPublishDirectly || status === 'pending_review') && <option value="pending_review">{t('statusSubmitForReview')}</option>}
              </select>
              {!canPublishDirectly && (
                <p className={styles.statusNote}>{t('statusNote')}</p>
              )}
            </div>
          </div>
          <div className={styles.formActions}>
            <button type="button" className={styles.cancelBtn} onClick={() => { setView('list'); resetForm(); }}>{t('cancel')}</button>
            <button type="submit" className={styles.saveBtn} disabled={saving}>
              {saving ? t('saving')
                : view === 'edit' ? t('saveChanges')
                : status === 'published' ? t('publishPost')
                : status === 'pending_review' ? t('statusSubmitForReview')
                : t('saveDraft')}
            </button>
          </div>
        </form>
      </div>
    );
  }

  /* List view */
  return (
    <div className={styles.page}>
      <div className={styles.pageHeader}>
        <div>
          <h1 className={styles.pageTitle}>{canReview ? t('pageTitle') : t('pageTitleOwn')}</h1>
          <p className={styles.pageSubtitle}>
            {canReview ? t('subtitleAll') : t('subtitleOwn')}
          </p>
        </div>
        <button className={styles.newBtn} onClick={startWriting}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
          {t('newPostBtn')}
        </button>
      </div>

      <div className={styles.filterBar}>
        {['all', 'published', 'pending_review', 'draft'].map(f => (
          <button key={f} className={styles.filterBtn + (filter === f ? ' ' + styles.filterBtnActive : '')} onClick={() => setFilter(f)}>
            {f === 'all' ? t('filterAll') : STATUS_LABELS[f]?.label ?? f}
            <span className={styles.filterCount}>
              {f === 'all' ? posts.length : posts.filter(p => p.status === f).length}
            </span>
          </button>
        ))}
      </div>

      {loading ? (
        <div className={styles.loading}><div className={styles.spinner} /></div>
      ) : loadFailed ? (
        <LoadFailed onRetry={fetchPosts} />
      ) : filtered.length === 0 ? (
        <div className={styles.empty}>
          <div className={styles.emptyIcon}>✍️</div>
          <p>{t('emptyText')}</p>
          <button className={styles.newBtn} style={{ marginTop: '1rem' }} onClick={startWriting}>
            {t('writeFirstPost')}
          </button>
        </div>
      ) : (
        <div className={styles.postList}>
          {filtered.map(post => {
            const si = STATUS_LABELS[post.status] ?? { label: post.status, color: '#94a3b8' };
            const isOwn = post.authorId === user.uid;
            // Own posts can only be edited while still unpublished, once a
            // curator/impact officer publishes it, firestore.rules rejects
            // further author-side edits (the update rule requires
            // resource.data.status in ['draft','pending_review']), so
            // offering Edit here would just lead to a failed-save alert.
            const canEdit = canReview || (isOwn && post.status !== 'published');
            const canDelete = canReview || isOwn;
            return (
              <div key={post.id} className={styles.postItem}>
                {post.imageUrl && <img src={post.imageUrl} alt="" className={styles.postThumb} loading="lazy" />}
                <div className={styles.postMain}>
                  <div className={styles.postTopRow}>
                    <span className={styles.postStatus} style={{ color: si.color, borderColor: si.color }}>{si.label}</span>
                    <span className={styles.postDate}>{timeAgo(post.createdAt)}</span>
                  </div>
                  <h3 className={styles.postTitle}>{post.title}</h3>
                  <p className={styles.postExcerpt}>{shorten(post.excerpt || post.content || '', 120)}</p>
                  {post.tags && post.tags.length > 0 && (
                    <div className={styles.postTags}>
                      {post.tags.slice(0, 3).map(tag => <span key={tag} className={styles.postTag}>{tag}</span>)}
                    </div>
                  )}
                  {canReview && (
                    <div className={styles.postAuthorLine}>{t('byAuthor')} <strong>{post.authorName}</strong> · <RoleLabel role={post.authorRole} /></div>
                  )}
                </div>
                <div className={styles.postActions}>
                  {canReview && post.status === 'pending_review' && (
                    <>
                      <button className={styles.approveBtn} onClick={() => handleStatusChange(post.id, 'published')}>{t('publishBtn')}</button>
                      <button className={styles.rejectBtn} onClick={() => handleStatusChange(post.id, 'draft')}>{t('rejectBtn')}</button>
                    </>
                  )}
                  {canReview && post.status === 'published' && (
                    <button className={styles.draftBtn} onClick={() => handleStatusChange(post.id, 'draft')}>{t('unpublishBtn')}</button>
                  )}
                  {canEdit && <button className={styles.editBtn} onClick={() => openEdit(post)}>{t('editBtn')}</button>}
                  {canDelete && <button className={styles.deleteBtn} onClick={() => handleDelete(post.id)}>{t('deleteBtn')}</button>}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
