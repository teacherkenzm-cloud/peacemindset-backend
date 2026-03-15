const PDFDocument = require('pdfkit');
const { parse } = require('csv-parse/sync');
const { query } = require('../utils/db');
const { getPresignedUrl, uploadBuffer } = require('../utils/storage');
const { v4: uuidv4 } = require('uuid');
const logger = require('../utils/logger');

// Admin: upload results (single or bulk CSV)
async function uploadResults(req, res) {
  const adminId = req.user.id;
  const { term, academicYear } = req.body;
  const file = req.file;

  if (!term) return res.status(400).json({ error: 'Term is required' });

  let results = [];

  // CSV bulk upload
  if (file && (file.mimetype === 'text/csv' || file.originalname?.endsWith('.csv'))) {
    // Read file from S3 or local buffer
    let csvContent;
    if (file.buffer) {
      csvContent = file.buffer.toString('utf8');
    } else {
      return res.status(400).json({ error: 'CSV file content not available' });
    }

    const records = parse(csvContent, {
      columns: true,
      skip_empty_lines: true,
      trim: true,
    });

    // Expected columns: child_id, subject, score, max_score, remarks
    for (const record of records) {
      if (!record.child_id || !record.subject || record.score === undefined) continue;

      const childCheck = await query('SELECT id FROM children WHERE id = $1', [record.child_id]);
      if (!childCheck.rows.length) continue;

      results.push({
        child_id: record.child_id,
        subject: record.subject,
        score: parseFloat(record.score),
        max_score: parseFloat(record.max_score || 100),
        remarks: record.remarks || null,
        term,
        academic_year: academicYear || record.academic_year,
      });
    }
  } else {
    // Single result via form
    const { childId, subject, score, maxScore, remarks } = req.body;
    if (!childId || !subject || score === undefined) {
      return res.status(400).json({ error: 'childId, subject, and score are required' });
    }
    results.push({
      child_id: childId,
      subject,
      score: parseFloat(score),
      max_score: parseFloat(maxScore || 100),
      remarks: remarks || null,
      term,
      academic_year: academicYear,
    });
  }

  if (!results.length) {
    return res.status(400).json({ error: 'No valid results to upload' });
  }

  // Insert results
  const inserted = [];
  for (const r of results) {
    // Upsert: if result exists for same child/term/subject, update
    const res_ = await query(
      `INSERT INTO results (child_id, term, academic_year, subject, score, max_score, remarks, uploaded_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       ON CONFLICT (child_id, term, subject, academic_year) DO UPDATE
       SET score = EXCLUDED.score, max_score = EXCLUDED.max_score, remarks = EXCLUDED.remarks, uploaded_by = EXCLUDED.uploaded_by, updated_at = NOW()
       RETURNING *`,
      [r.child_id, r.term, r.academic_year, r.subject, r.score, r.max_score, r.remarks, adminId]
    );
    inserted.push(res_.rows[0]);
  }

  logger.info(`Results uploaded: ${inserted.length} records by admin ${adminId}`);

  res.status(201).json({
    message: `${inserted.length} result(s) uploaded successfully`,
    count: inserted.length,
  });
}

// Get results for a child (parent or admin)
async function getChildResults(req, res) {
  const { childId } = req.params;
  const { term, academicYear } = req.query;
  const userId = req.user.id;
  const isAdmin = req.user.role === 'admin';

  // If parent, verify child belongs to them
  if (!isAdmin) {
    const childCheck = await query(
      'SELECT id FROM children WHERE id = $1 AND parent_id = $2',
      [childId, userId]
    );
    if (!childCheck.rows.length) {
      return res.status(403).json({ error: 'Access denied' });
    }
  }

  let whereClause = 'WHERE r.child_id = $1';
  const params = [childId];

  if (term) {
    params.push(term);
    whereClause += ` AND r.term = $${params.length}`;
  }
  if (academicYear) {
    params.push(academicYear);
    whereClause += ` AND r.academic_year = $${params.length}`;
  }

  const result = await query(
    `SELECT r.*, c.name as child_name, c.class as child_class, c.admission_no,
            u.name as uploaded_by_name
     FROM results r
     JOIN children c ON c.id = r.child_id
     LEFT JOIN users u ON u.id = r.uploaded_by
     ${whereClause}
     ORDER BY r.term, r.subject`,
    params
  );

  const childInfo = result.rows.length ? {
    name: result.rows[0].child_name,
    class: result.rows[0].child_class,
    admissionNo: result.rows[0].admission_no,
  } : null;

  // Group by term
  const byTerm = {};
  for (const row of result.rows) {
    if (!byTerm[row.term]) byTerm[row.term] = [];
    byTerm[row.term].push({
      id: row.id,
      subject: row.subject,
      score: parseFloat(row.score),
      maxScore: parseFloat(row.max_score),
      percentage: Math.round((parseFloat(row.score) / parseFloat(row.max_score)) * 100),
      grade: getGrade(parseFloat(row.score) / parseFloat(row.max_score) * 100),
      remarks: row.remarks,
      term: row.term,
      academicYear: row.academic_year,
    });
  }

  res.json({ child: childInfo, results: byTerm });
}

// Download PDF report card
async function downloadResultPDF(req, res) {
  const { childId } = req.params;
  const { term, academicYear } = req.query;
  const userId = req.user.id;
  const isAdmin = req.user.role === 'admin';

  if (!isAdmin) {
    const childCheck = await query(
      'SELECT id FROM children WHERE id = $1 AND parent_id = $2',
      [childId, userId]
    );
    if (!childCheck.rows.length) {
      return res.status(403).json({ error: 'Access denied' });
    }
  }

  const childResult = await query('SELECT * FROM children WHERE id = $1', [childId]);
  if (!childResult.rows.length) return res.status(404).json({ error: 'Child not found' });
  const child = childResult.rows[0];

  let whereClause = 'WHERE r.child_id = $1';
  const params = [childId];
  if (term) { params.push(term); whereClause += ` AND r.term = $${params.length}`; }
  if (academicYear) { params.push(academicYear); whereClause += ` AND r.academic_year = $${params.length}`; }

  const resultsData = await query(
    `SELECT * FROM results r ${whereClause} ORDER BY r.term, r.subject`,
    params
  );

  // Generate PDF
  const doc = new PDFDocument({ margin: 50, size: 'A4' });
  const chunks = [];
  doc.on('data', (chunk) => chunks.push(chunk));

  await new Promise((resolve, reject) => {
    doc.on('end', resolve);
    doc.on('error', reject);

    // Header
    doc.rect(0, 0, doc.page.width, 120).fill('#1B5E20');
    doc.fillColor('white').fontSize(22).font('Helvetica-Bold')
      .text('PEACE MINDSET PRIVATE SCHOOL', 50, 30, { align: 'center' });
    doc.fontSize(11).font('Helvetica')
      .text('Mokambo, Mufulira • Opposite New Immigration Camp', { align: 'center' });
    doc.fontSize(14).font('Helvetica-Bold')
      .text('STUDENT REPORT CARD', { align: 'center', y: 85 });

    // Student info
    doc.fillColor('#1B5E20').rect(50, 140, doc.page.width - 100, 1).fill();
    doc.fillColor('#333').fontSize(12).font('Helvetica-Bold')
      .text(`Student Name: `, 50, 155)
      .font('Helvetica').text(child.name, 170, 155);
    doc.font('Helvetica-Bold').text(`Class: `, 50, 175)
      .font('Helvetica').text(child.class || 'N/A', 100, 175);
    doc.font('Helvetica-Bold').text(`Admission No: `, 300, 175)
      .font('Helvetica').text(child.admission_no || 'N/A', 400, 175);
    if (term) {
      doc.font('Helvetica-Bold').text(`Term: `, 50, 195)
        .font('Helvetica').text(`Term ${term}`, 100, 195);
    }
    if (academicYear) {
      doc.font('Helvetica-Bold').text(`Academic Year: `, 300, 195)
        .font('Helvetica').text(academicYear, 415, 195);
    }

    doc.fillColor('#1B5E20').rect(50, 220, doc.page.width - 100, 1).fill();

    // Results table
    const groupedByTerm = {};
    for (const row of resultsData.rows) {
      if (!groupedByTerm[row.term]) groupedByTerm[row.term] = [];
      groupedByTerm[row.term].push(row);
    }

    let yPos = 240;

    for (const [termKey, subjects] of Object.entries(groupedByTerm)) {
      // Term header
      doc.fillColor('#e8f5e9').rect(50, yPos, doc.page.width - 100, 25).fill();
      doc.fillColor('#1B5E20').fontSize(11).font('Helvetica-Bold')
        .text(`TERM ${termKey} RESULTS`, 55, yPos + 7);
      yPos += 35;

      // Table header
      doc.fillColor('#1B5E20').rect(50, yPos, doc.page.width - 100, 22).fill();
      doc.fillColor('white').fontSize(10).font('Helvetica-Bold')
        .text('SUBJECT', 55, yPos + 6)
        .text('SCORE', 250, yPos + 6)
        .text('OUT OF', 320, yPos + 6)
        .text('%', 390, yPos + 6)
        .text('GRADE', 430, yPos + 6)
        .text('REMARKS', 480, yPos + 6);
      yPos += 22;

      let totalScore = 0, totalMax = 0;
      for (let i = 0; i < subjects.length; i++) {
        const s = subjects[i];
        const pct = Math.round((parseFloat(s.score) / parseFloat(s.max_score)) * 100);
        const grade = getGrade(pct);
        totalScore += parseFloat(s.score);
        totalMax += parseFloat(s.max_score);

        if (i % 2 === 0) {
          doc.fillColor('#f9f9f9').rect(50, yPos, doc.page.width - 100, 20).fill();
        }
        doc.fillColor('#333').fontSize(9).font('Helvetica')
          .text(s.subject, 55, yPos + 5)
          .text(String(parseFloat(s.score)), 250, yPos + 5)
          .text(String(parseFloat(s.max_score)), 320, yPos + 5)
          .text(`${pct}%`, 390, yPos + 5)
          .fillColor(getGradeColor(grade)).font('Helvetica-Bold')
          .text(grade, 430, yPos + 5)
          .fillColor('#333').font('Helvetica')
          .text(s.remarks || '', 480, yPos + 5, { width: 80 });
        yPos += 20;
      }

      // Average row
      const avgPct = Math.round((totalScore / totalMax) * 100);
      doc.fillColor('#e8f5e9').rect(50, yPos, doc.page.width - 100, 22).fill();
      doc.fillColor('#1B5E20').fontSize(10).font('Helvetica-Bold')
        .text('AVERAGE', 55, yPos + 6)
        .text(`${avgPct}%`, 390, yPos + 6)
        .text(getGrade(avgPct), 430, yPos + 6);
      yPos += 35;

      if (yPos > doc.page.height - 100) {
        doc.addPage();
        yPos = 50;
      }
    }

    // Footer
    doc.fillColor('#1B5E20').rect(0, doc.page.height - 60, doc.page.width, 60).fill();
    doc.fillColor('white').fontSize(9)
      .text(`Generated: ${new Date().toLocaleDateString('en-ZM')}`, 50, doc.page.height - 40, { align: 'left' })
      .text('Peace Mindset Private School • Better Education for Tomorrow', { align: 'center' });

    doc.end();
  });

  const buffer = Buffer.concat(chunks);
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="report-card-${child.name.replace(/\s+/g, '-')}.pdf"`);
  res.send(buffer);
}

function getGrade(percentage) {
  if (percentage >= 90) return 'A+';
  if (percentage >= 80) return 'A';
  if (percentage >= 70) return 'B';
  if (percentage >= 60) return 'C';
  if (percentage >= 50) return 'D';
  return 'F';
}

function getGradeColor(grade) {
  const colors = { 'A+': '#1B5E20', 'A': '#2E7D32', 'B': '#1565C0', 'C': '#E65100', 'D': '#F57F17', 'F': '#B71C1C' };
  return colors[grade] || '#333';
}

module.exports = { uploadResults, getChildResults, downloadResultPDF };
