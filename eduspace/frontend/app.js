const API = '';
let currentUser = null;

function navigate(page, data) {
  window.history.pushState({ page, data }, '', `#${page}`);
  render(page, data);
}

window.addEventListener('popstate', (e) => {
  const page = e.state?.page || location.hash.slice(1) || 'landing';
  render(page, e.state?.data);
});

async function api(path, opts = {}) {
  const res = await fetch(`${API}${path}`, {
    credentials: 'include',
    headers: { 'Content-Type': 'application/json', ...opts.headers },
    ...opts,
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Request failed');
  return data;
}

async function checkAuth() {
  try {
    const data = await api('/auth/me');
    currentUser = data.user;
    updateNav();
    return currentUser;
  } catch {
    currentUser = null;
    updateNav();
    return null;
  }
}

function updateNav() {
  const login = document.getElementById('nav-login');
  const logout = document.getElementById('nav-logout');
  const userEl = document.getElementById('nav-user');
  const gradesNav = document.getElementById('nav-grades');
  const teacherNav = document.getElementById('nav-teacher');
  if (currentUser) {
    login.style.display = 'none';
    logout.style.display = '';
    userEl.style.display = '';
    userEl.textContent = currentUser.email;
    gradesNav.style.display = currentUser.role === 'student' ? '' : 'none';
    teacherNav.style.display = (currentUser.role === 'teacher' || currentUser.role === 'admin') ? '' : 'none';
  } else {
    login.style.display = '';
    logout.style.display = 'none';
    userEl.style.display = 'none';
    gradesNav.style.display = 'none';
    teacherNav.style.display = 'none';
  }
}

async function logout() {
  await api('/auth/logout', { method: 'POST' });
  currentUser = null;
  navigate('landing');
}

function render(page, data) {
  const el = document.getElementById('content');
  const pages = {
    landing: renderLanding,
    login: renderLogin,
    register: renderRegister,
    courses: renderCourses,
    course: renderCourseDetail,
    submit: renderSubmit,
    grades: renderGrades,
    teacher: renderTeacher,
  };
  (pages[page] || renderLanding)(el, data);
}

function renderLanding(el) {
  el.innerHTML = `
    <div class="landing-hero">
      <h1>EduSpace</h1>
      <p>A modern learning platform built for students and educators. Explore courses, submit assignments, and track your progress.</p>
      <button class="btn btn-primary" onclick="navigate('courses')" style="font-size:1.1rem;padding:0.8rem 2rem">Browse Courses</button>
      ${!currentUser ? `
        <div style="margin-top:1.5rem">
          <button class="btn btn-secondary" onclick="navigate('register')">Create Account</button>
        </div>
      ` : ''}
    </div>
    <div class="landing-features">
      <div class="card"><h3>Discover Courses</h3><p style="color:#94a3b8;margin-top:0.5rem">Browse courses across multiple levels from experienced instructors.</p></div>
      <div class="card"><h3>Submit Work</h3><p style="color:#94a3b8;margin-top:0.5rem">Submit assignments and receive feedback from your instructors.</p></div>
      <div class="card"><h3>Track Progress</h3><p style="color:#94a3b8;margin-top:0.5rem">Monitor your grades and academic performance in real time.</p></div>
      <div class="card"><h3>Teach & Grade</h3><p style="color:#94a3b8;margin-top:0.5rem">Create courses, manage assignments, and grade student submissions.</p></div>
    </div>
  `;
}

function renderLogin(el) {
  el.innerHTML = `
    <div style="max-width:420px;margin:3rem auto">
      <h2>Login</h2>
      <form id="loginForm" class="card">
        <div class="form-group"><label>Email</label><input type="email" id="loginEmail" required></div>
        <div class="form-group"><label>Password</label><input type="password" id="loginPass" required></div>
        <div id="loginMsg"></div>
        <button class="btn btn-primary" type="submit" style="width:100%;margin-top:0.5rem">Login</button>
      </form>
      <p style="text-align:center;margin-top:1rem;color:#94a3b8">No account? <a onclick="navigate('register')" style="color:#10b981;cursor:pointer">Register</a></p>
    </div>
  `;
  document.getElementById('loginForm').onsubmit = async (e) => {
    e.preventDefault();
    try {
      await api('/auth/login', { method: 'POST', body: JSON.stringify({ email: document.getElementById('loginEmail').value, password: document.getElementById('loginPass').value }) });
      await checkAuth();
      navigate('courses');
    } catch (err) {
      document.getElementById('loginMsg').innerHTML = `<div class="error">${err.message}</div>`;
    }
  };
}

function renderRegister(el) {
  el.innerHTML = `
    <div style="max-width:420px;margin:3rem auto">
      <h2>Register</h2>
      <form id="regForm" class="card">
        <div class="form-group"><label>Email</label><input type="email" id="regEmail" required></div>
        <div class="form-group"><label>Name</label><input type="text" id="regName" required></div>
        <div class="form-group"><label>Password</label><input type="password" id="regPass" required></div>
        <div class="form-group"><label>Role</label>
          <select id="regRole"><option value="student">Student</option><option value="teacher">Teacher</option></select>
        </div>
        <div id="regMsg"></div>
        <button class="btn btn-primary" type="submit" style="width:100%;margin-top:0.5rem">Register</button>
      </form>
      <p style="text-align:center;margin-top:1rem;color:#94a3b8">Have an account? <a onclick="navigate('login')" style="color:#10b981;cursor:pointer">Login</a></p>
    </div>
  `;
  document.getElementById('regForm').onsubmit = async (e) => {
    e.preventDefault();
    try {
      await api('/auth/register', {
        method: 'POST',
        body: JSON.stringify({ email: document.getElementById('regEmail').value, name: document.getElementById('regName').value, password: document.getElementById('regPass').value, role: document.getElementById('regRole').value })
      });
      await checkAuth();
      navigate('courses');
    } catch (err) {
      document.getElementById('regMsg').innerHTML = `<div class="error">${err.message}</div>`;
    }
  };
}

async function renderCourses(el) {
  el.innerHTML = '<div class="empty-state">Loading courses...</div>';
  let courses = [];
  try {
    const data = await api('/api/courses');
    courses = data.courses;
  } catch (_) {}
  el.innerHTML = `
    <h2 style="margin-bottom:1rem">Course Catalog</h2>
    <div class="filters">
      <input type="text" id="courseSearch" placeholder="Search courses..." style="min-width:250px" oninput="filterCourses()">
      <select id="courseLevel" onchange="filterCourses()">
        <option value="">All Levels</option>
        <option value="beginner">Beginner</option>
        <option value="intermediate">Intermediate</option>
        <option value="advanced">Advanced</option>
      </select>
    </div>
    <div id="courseGrid" class="grid"></div>
  `;
  window._allCourses = courses;
  filterCourses();
}

function filterCourses() {
  const search = document.getElementById('courseSearch')?.value?.toLowerCase() || '';
  const level = document.getElementById('courseLevel')?.value || '';
  let filtered = window._allCourses || [];
  if (search) filtered = filtered.filter(c => c.title.toLowerCase().includes(search) || c.description.toLowerCase().includes(search));
  if (level) filtered = filtered.filter(c => c.level === level);
  const grid = document.getElementById('courseGrid');
  if (!filtered.length) { grid.innerHTML = '<div class="empty-state">No courses found</div>'; return; }
  grid.innerHTML = filtered.map(c => `
    <div class="card" onclick="navigate('course', ${c.id})" style="cursor:pointer">
      <div style="display:flex;justify-content:space-between;align-items:start">
        <h3>${esc(c.title)}</h3>
        <span class="badge badge-${c.level === 'advanced' ? 'red' : c.level === 'intermediate' ? 'yellow' : 'blue'}">${c.level}</span>
      </div>
      <p style="color:#94a3b8;margin-top:0.5rem;font-size:0.9rem">${esc(c.description || 'No description').slice(0, 120)}</p>
      <p style="color:#64748b;margin-top:0.8rem;font-size:0.8rem">Max ${c.max_students} students</p>
    </div>
  `).join('');
}

async function renderCourseDetail(el, courseId) {
  el.innerHTML = '<div class="empty-state">Loading...</div>';
  try {
    const { course, enrollment_count } = await api(`/api/courses/${courseId}`);
    let assignments = [];
    let isEnrolled = false;
    if (currentUser) {
      try { const data = await api(`/api/courses/${courseId}/assignments`); assignments = data.assignments; } catch (_) {}
      if (currentUser.role === 'student') {
        try { const data = await api(`/api/courses/${courseId}/enrollments`); isEnrolled = data.enrollments.some(e => e.student_id === currentUser.id && e.status === 'active'); } catch (_) {}
      }
    }
    el.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:start;margin-bottom:1.5rem">
        <div>
          <h2>${esc(course.title)}</h2>
          <span class="badge badge-${course.level === 'advanced' ? 'red' : course.level === 'intermediate' ? 'yellow' : 'blue'}">${course.level}</span>
          <span style="color:#64748b;margin-left:1rem">${enrollment_count}/${course.max_students} enrolled</span>
        </div>
        ${currentUser?.role === 'student' && !isEnrolled ? `<button class="btn btn-primary" onclick="enrollCourse(${courseId})">Enroll</button>` : ''}
        ${isEnrolled ? '<span class="badge badge-green">Enrolled</span>' : ''}
      </div>
      <div class="card"><p style="color:#94a3b8">${esc(course.description || 'No description')}</p></div>
      <h3 style="margin:1.5rem 0 1rem">Assignments</h3>
      ${currentUser?.role === 'teacher' || currentUser?.role === 'admin' ? `
        <button class="btn btn-secondary" onclick="showCreateAssignment(${courseId})" style="margin-bottom:1rem">+ New Assignment</button>
      ` : ''}
      <div id="createAssignmentForm"></div>
      ${assignments.length ? assignments.map(a => `
        <div class="card">
          <div style="display:flex;justify-content:space-between;align-items:start">
            <div>
              <h3>${esc(a.title)}</h3>
              <p style="color:#94a3b8;margin-top:0.3rem">${esc(a.description || '')}</p>
              <p style="color:#64748b;margin-top:0.5rem;font-size:0.85rem">Due: ${a.due_date ? new Date(a.due_date).toLocaleDateString() : 'No deadline'} | Max: ${a.max_score} pts</p>
            </div>
            <div>
              ${currentUser?.role === 'student' && isEnrolled ? `<button class="btn btn-primary" onclick="navigate('submit', ${a.id})" style="font-size:0.8rem">Submit</button>` : ''}
              ${currentUser?.role === 'teacher' || currentUser?.role === 'admin' ? `<button class="btn btn-secondary" onclick="viewSubmissions(${a.id})" style="font-size:0.8rem">Submissions</button>` : ''}
            </div>
          </div>
          <div id="submissions-${a.id}"></div>
        </div>
      `).join('') : '<div class="empty-state">No assignments yet</div>'}
    `;
  } catch (err) {
    el.innerHTML = `<div class="error">${err.message}</div>`;
  }
}

async function enrollCourse(courseId) {
  try {
    await api(`/api/courses/${courseId}/enroll`, { method: 'POST' });
    navigate('course', courseId);
  } catch (err) {
    alert(err.message);
  }
}

function showCreateAssignment(courseId) {
  document.getElementById('createAssignmentForm').innerHTML = `
    <div class="card" style="margin-bottom:1rem">
      <h3>New Assignment</h3>
      <form id="createAssignmentFormInner">
        <div class="form-group"><label>Title</label><input type="text" id="assignTitle" required></div>
        <div class="form-group"><label>Description</label><textarea id="assignDesc"></textarea></div>
        <div class="form-group"><label>Due Date</label><input type="datetime-local" id="assignDue"></div>
        <div class="form-group"><label>Max Score</label><input type="number" id="assignMax" value="100"></div>
        <button class="btn btn-primary" type="submit">Create</button>
        <button class="btn btn-secondary" type="button" onclick="document.getElementById('createAssignmentForm').innerHTML=''" style="margin-left:0.5rem">Cancel</button>
      </form>
    </div>
  `;
  document.getElementById('createAssignmentFormInner').onsubmit = async (e) => {
    e.preventDefault();
    try {
      await api(`/api/courses/${courseId}/assignments`, {
        method: 'POST',
        body: JSON.stringify({
          title: document.getElementById('assignTitle').value,
          description: document.getElementById('assignDesc').value,
          due_date: document.getElementById('assignDue').value || null,
          max_score: parseInt(document.getElementById('assignMax').value) || 100,
        })
      });
      navigate('course', courseId);
    } catch (err) { alert(err.message); }
  };
}

async function viewSubmissions(assignmentId) {
  const el = document.getElementById(`submissions-${assignmentId}`);
  if (el.innerHTML) { el.innerHTML = ''; return; }
  try {
    const { submissions } = await api(`/api/assignments/${assignmentId}/submissions`);
    el.innerHTML = submissions.length ? `
      <table style="margin-top:1rem">
        <tr><th>Student</th><th>Submitted</th><th>Grade</th><th>Action</th></tr>
        ${submissions.map(s => `
          <tr>
            <td>${s.student_id}</td>
            <td>${new Date(s.submitted_at).toLocaleDateString()}</td>
            <td>${s.grade !== null ? `${s.grade}/100` : '<span style="color:#fbbf24">Pending</span>'}</td>
            <td>${s.grade === null ? `<button class="btn btn-primary" onclick="showGradeForm(${s.id})" style="font-size:0.75rem">Grade</button>` : ''}</td>
          </tr>
        `).join('')}
      </table>
      <div id="gradeFormArea"></div>
    ` : '<p style="color:#64748b;margin-top:1rem">No submissions</p>';
  } catch (err) { el.innerHTML = `<div class="error">${err.message}</div>`; }
}

function showGradeForm(submissionId) {
  document.getElementById('gradeFormArea').innerHTML = `
    <div class="card" style="margin-top:1rem">
      <form id="gradeFormInner">
        <div class="form-group"><label>Score</label><input type="number" id="gradeScore" min="0" max="100" required></div>
        <div class="form-group"><label>Feedback</label><textarea id="gradeFeedback"></textarea></div>
        <button class="btn btn-primary" type="submit">Submit Grade</button>
      </form>
    </div>
  `;
  document.getElementById('gradeFormInner').onsubmit = async (e) => {
    e.preventDefault();
    try {
      await api(`/api/submissions/${submissionId}/grade`, {
        method: 'POST',
        body: JSON.stringify({ grade: parseInt(document.getElementById('gradeScore').value), feedback: document.getElementById('gradeFeedback').value })
      });
      alert('Grade submitted');
      location.reload();
    } catch (err) { alert(err.message); }
  };
}

function renderSubmit(el, assignmentId) {
  el.innerHTML = `
    <div style="max-width:600px;margin:2rem auto">
      <h2>Submit Assignment</h2>
      <form id="submitForm" class="card">
        <div class="form-group"><label>Your Answer</label><textarea id="submitContent" required placeholder="Write your submission here..."></textarea></div>
        <div class="form-group"><label>File URL (optional)</label><input type="url" id="submitFile" placeholder="https://..."></div>
        <button class="btn btn-primary" type="submit">Submit</button>
      </form>
    </div>
  `;
  document.getElementById('submitForm').onsubmit = async (e) => {
    e.preventDefault();
    try {
      await api(`/api/assignments/${assignmentId}/submit`, {
        method: 'POST',
        body: JSON.stringify({ content: document.getElementById('submitContent').value, file_url: document.getElementById('submitFile').value || null })
      });
      alert('Submitted!');
      navigate('courses');
    } catch (err) { alert(err.message); }
  };
}

async function renderGrades(el) {
  el.innerHTML = '<div class="empty-state">Loading...</div>';
  try {
    const { grades } = await api('/api/grades');
    if (!grades.length) { el.innerHTML = '<div class="empty-state"><h2>My Grades</h2><p>No grades yet</p></div>'; return; }
    const avg = Math.round(grades.reduce((s, g) => s + g.score, 0) / grades.length);
    el.innerHTML = `
      <h2 style="margin-bottom:1rem">My Grades</h2>
      <div class="stats"><div class="stat-card"><div class="stat-value">${avg}%</div><div class="stat-label">Average</div></div>
        <div class="stat-card"><div class="stat-value">${grades.length}</div><div class="stat-label">Graded</div></div></div>
      <table><tr><th>Course</th><th>Assignment</th><th>Score</th><th>Date</th></tr>
        ${grades.map(g => `<tr><td>${esc(g.course_title)}</td><td>${esc(g.assignment_title)}</td><td>${g.score}/100</td><td>${new Date(g.graded_at).toLocaleDateString()}</td></tr>`).join('')}
      </table>
    `;
  } catch (err) { el.innerHTML = `<div class="error">${err.message}</div>`; }
}

async function renderTeacher(el) {
  if (!currentUser || (currentUser.role !== 'teacher' && currentUser.role !== 'admin')) { navigate('login'); return; }
  el.innerHTML = '<div class="empty-state">Loading...</div>';
  let courses = [];
  try { const data = await api('/api/courses'); courses = (data.courses || []).filter(c => c.instructor_id === currentUser.id); } catch (_) {}
  el.innerHTML = `
    <h2 style="margin-bottom:1rem">Teacher Dashboard</h2>
    <button class="btn btn-primary" onclick="showCreateCourse()" style="margin-bottom:1.5rem">+ New Course</button>
    <div id="createCourseArea"></div>
    <div class="grid">
      ${courses.length ? courses.map(c => `
        <div class="card" onclick="navigate('course', ${c.id})" style="cursor:pointer">
          <div style="display:flex;justify-content:space-between"><h3>${esc(c.title)}</h3>
            <span class="badge badge-${c.is_published ? 'green' : 'yellow'}">${c.is_published ? 'Published' : 'Draft'}</span></div>
          <p style="color:#94a3b8;margin-top:0.3rem;font-size:0.9rem">${esc(c.description || '').slice(0, 80)}</p>
        </div>
      `).join('') : '<div class="empty-state">No courses yet. Create one!</div>'}
    </div>
  `;
}

function showCreateCourse() {
  document.getElementById('createCourseArea').innerHTML = `
    <div class="card" style="margin-bottom:1.5rem">
      <h3>Create Course</h3>
      <form id="createCourseForm">
        <div class="form-group"><label>Title</label><input type="text" id="courseTitle" required></div>
        <div class="form-group"><label>Description</label><textarea id="courseDesc"></textarea></div>
        <div class="form-group"><label>Level</label>
          <select id="courseLevelInput"><option value="beginner">Beginner</option><option value="intermediate">Intermediate</option><option value="advanced">Advanced</option></select>
        </div>
        <div class="form-group"><label>Max Students</label><input type="number" id="courseMax" value="30"></div>
        <button class="btn btn-primary" type="submit">Create</button>
        <button class="btn btn-secondary" type="button" onclick="document.getElementById('createCourseArea').innerHTML=''" style="margin-left:0.5rem">Cancel</button>
      </form>
    </div>
  `;
  document.getElementById('createCourseForm').onsubmit = async (e) => {
    e.preventDefault();
    try {
      await api('/api/courses', {
        method: 'POST',
        body: JSON.stringify({ title: document.getElementById('courseTitle').value, description: document.getElementById('courseDesc').value, level: document.getElementById('courseLevelInput').value, max_students: parseInt(document.getElementById('courseMax').value) })
      });
      navigate('teacher');
    } catch (err) { alert(err.message); }
  };
}

function esc(s) { const d = document.createElement('div'); d.textContent = s; return d.innerHTML; }

window.addEventListener('DOMContentLoaded', async () => {
  await checkAuth();
  const page = location.hash.slice(1) || 'landing';
  render(page);
});
