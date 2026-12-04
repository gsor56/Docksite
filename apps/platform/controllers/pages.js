import { platformUrl } from '@docksite/config/urls';
import { db } from '@docksite/db';
import { listTools, linkTool } from '@docksite/db/repositories/tools';
import { categories, findCategory } from '@docksite/db/repositories/taxonomy';
import { parse, submissionSchema } from '@docksite/utils/validation';
import { HttpError } from '@docksite/utils/http';
import { submissionsByUser, submitProject } from '@docksite/db/repositories/submissions';
import { canAccessCms } from '@docksite/auth/roles';
import { config } from '@docksite/config';

export function home(req, res) {
  res.render('home', {
    title: res.locals.platformName,
    canonical: platformUrl('/'),
    total: listTools({ limit: 1 }).total,
    featured: listTools({ featured: true, limit: 6 }).tools,
    recent: listTools({ limit: 6 }).tools,
    categories: categories(),
  });
}
export const categoryIndex = (req, res) =>
  res.render('categories/index', {
    title: 'Categories',
    canonical: platformUrl('/categories'),
    categories: categories(),
  });
export function categoryShow(req, res) {
  const category = findCategory(req.params.slug);
  if (!category) throw new HttpError(404, 'Category not found.');
  res.render('categories/show', {
    title: category.name,
    description: category.description,
    canonical: platformUrl(`/categories/${category.slug}`),
    category,
    result: listTools({ category: category.slug, limit: 100 }),
  });
}
export const buildPage = (req, res) =>
  res.render('build', { title: 'Submit your project', categories: categories() });
export function submitIdea(req, res) {
  if (
    config.PROJECT_REPO_REVIEW_ENABLED &&
    Object.keys(req.body).some((key) => /url|link/i.test(key))
  )
    throw new HttpError(
      422,
      'Submit working projects through the GitHub repository form. Ideas do not accept links.',
    );
  const data = parse(submissionSchema, req.body);
  if (config.PROJECTS_ENABLED && data.project_url) return res.redirect(303, '/projects/submit');
  if (
    data.category_id &&
    !db.prepare('SELECT id FROM categories WHERE id = ?').get(data.category_id)
  )
    throw new HttpError(422, 'Category not found.');
  submitProject(data, req.user);
  req.session.flash = 'Your submission is awaiting review.';
  res.redirect('/dashboard');
}
export function dashboard(req, res) {
  const submissions = submissionsByUser(req.user.id);
  const links = db
    .prepare('SELECT COUNT(*) AS total FROM short_links WHERE user_id = ? AND deleted_at IS NULL')
    .get(req.user.id).total;
  res.render('dashboard', {
    title: 'Dashboard',
    submissions,
    links,
    shortener: linkTool(),
    cmsReady: canAccessCms(req.user),
  });
}
