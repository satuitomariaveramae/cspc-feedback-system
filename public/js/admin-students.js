// Admin > Student Records: add / edit dialogs.
(function () {
  var dlg = document.getElementById('studentDialog');
  var form = document.getElementById('studentForm');
  if (!dlg || !form) return;

  var title = document.getElementById('studentDialogTitle');
  var note = document.getElementById('studentNote');
  var submit = document.getElementById('studentSubmit');
  var f = {
    name: document.getElementById('sf_full_name'),
    sid: document.getElementById('sf_student_id'),
    email: document.getElementById('sf_cspc_email'),
    course: document.getElementById('sf_course'),
    year: document.getElementById('sf_year_level'),
    section: document.getElementById('sf_section')
  };

  function openStudent(mode, id, vals, registered) {
    var adding = mode === 'add';
    form.action = adding ? '/admin/students' : '/admin/students/' + id + '/edit';
    title.textContent = adding ? 'Add Student' : 'Edit Student Record';
    submit.textContent = adding ? 'Add Record' : 'Save Changes';
    note.textContent = registered
      ? 'This student already has an account. Changes here also update their account details.'
      : 'Enter the details exactly as they appear in the school\u2019s official records. Students must match the name, ID and email to register.';
    f.name.value = vals.full_name || '';
    f.sid.value = vals.student_id || '';
    f.email.value = vals.cspc_email || '';
    f.course.value = vals.course || '';
    f.year.value = vals.year_level || '';
    f.section.value = vals.section || '';
    if (dlg.showModal) dlg.showModal(); else dlg.setAttribute('open', '');
    f.name.focus();
  }

  document.getElementById('addStudentBtn').addEventListener('click', function () {
    openStudent('add', null, {}, false);
  });
  document.querySelectorAll('.stu-edit').forEach(function (b) {
    b.addEventListener('click', function () {
      openStudent('edit', b.dataset.id, { full_name: b.dataset.name, student_id: b.dataset.sid, cspc_email: b.dataset.email, course: b.dataset.course, year_level: b.dataset.year, section: b.dataset.section }, !!b.dataset.registered);
    });
  });
  document.getElementById('studentCancel').addEventListener('click', function () { dlg.close(); });
  dlg.addEventListener('click', function (e) { if (e.target === dlg) dlg.close(); });

  // Quick client-side check (the server re-validates everything)
  form.addEventListener('submit', function (e) {
    var ok = f.name.value.trim() && f.sid.value.trim() && /^[^\s@]+@my\.cspc\.edu\.ph$/i.test(f.email.value.trim());
    if (!ok) {
      e.preventDefault();
      note.textContent = 'Please fill in all three fields. The email must end in @my.cspc.edu.ph.';
      note.classList.add('is-error');
    }
  });

  var again = null;
  try {
    var formData = document.getElementById('student-form-data');
    again = formData ? JSON.parse(formData.textContent) : null;
  } catch (err) { again = null; }
  if (again) openStudent(again.mode, again.id, again.values || {}, false);
})();
