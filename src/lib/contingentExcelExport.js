import QRCode from 'qrcode';

export function buildParticipantLookupUrl(participantId, baseUrl = window.location.href) {
  const originUrl = new URL(baseUrl);
  const lookupUrl = new URL(originUrl.pathname, originUrl.origin);
  lookupUrl.searchParams.set('lookup', String(participantId || '').trim());
  return lookupUrl.toString();
}

export async function buildContingentExcelBuffer({
  group,
  participants,
  settings,
  totalFees,
  totalPaid,
  baseUrl = window.location.href,
}) {
  const excelModule = await import('exceljs');
  const ExcelJS = excelModule.default || excelModule;
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'BSP Agusan Council Jamboree System';
  workbook.created = new Date();

  const summarySheet = workbook.addWorksheet('Registration Summary');
  const summaryRows = [
    ['Boy Scouts of the Philippines - Agusan Council'],
    [settings.jamboreeName],
    [settings.venue],
    ['Contingent Registration Report'],
    [],
    ['Contingent', group.refNo],
    ['School / Unit', group.school],
    ['Division', group.division],
    ['District', group.district],
    ['Registration Date', group.regDate || ''],
    ['Bank Reference', group.bankReference || ''],
    [],
    ['Participants', participants.length],
    ['Total Fees', totalFees],
    ['Paid', totalPaid],
    ['Balance', totalFees - totalPaid],
  ];
  summaryRows.forEach((row) => summarySheet.addRow(row));
  summarySheet.columns = [{ width: 24 }, { width: 44 }];
  summarySheet.getRow(1).font = { bold: true };
  summarySheet.getRow(4).font = { bold: true };

  const participantsSheet = workbook.addWorksheet('Participants');
  participantsSheet.columns = [
    { header: 'Participant ID', width: 20 },
    { header: 'Full Name', width: 30 },
    { header: 'School / Unit', width: 36 },
    { header: 'Section', width: 22 },
    { header: 'Age', width: 10 },
    { header: 'Gender', width: 14 },
    { header: 'Fee', width: 14 },
    { header: 'Paid', width: 14 },
    { header: 'Balance', width: 14 },
    { header: 'QR Code', width: 18 },
  ];

  const headerRow = participantsSheet.getRow(1);
  headerRow.font = { bold: true };
  headerRow.height = 24;
  headerRow.alignment = { vertical: 'middle' };
  headerRow.getCell(10).alignment = { horizontal: 'center', vertical: 'middle' };

  const qrEntries = await Promise.all(
    participants.map(async (participant) => {
      const participantId = String(participant.id || '').trim();
      if (!participantId) {
        return { participant, lookupUrl: '', dataUrl: '' };
      }

      const lookupUrl = buildParticipantLookupUrl(participantId, baseUrl);
      const dataUrl = await QRCode.toDataURL(lookupUrl, {
        width: 240,
        margin: 1,
        errorCorrectionLevel: 'M',
      });
      return { participant, lookupUrl, dataUrl };
    }),
  );

  qrEntries.forEach(({ participant, lookupUrl, dataUrl }, index) => {
    const row = participantsSheet.addRow([
      participant.id,
      participant.fullName,
      participant.school || group.school || '',
      participant.category,
      participant.age ?? '',
      participant.sex || '',
      participant.feeSnapshot,
      participant.paidAmount,
      participant.feeSnapshot - participant.paidAmount,
      '',
    ]);
    row.height = 80;
    row.alignment = { vertical: 'middle' };

    if (dataUrl) {
      const imageId = workbook.addImage({
        base64: dataUrl,
        extension: 'png',
      });
      participantsSheet.addImage(imageId, {
        tl: { col: 9.15, row: index + 1.08 },
        ext: { width: 92, height: 92 },
        editAs: 'oneCell',
        hyperlinks: {
          hyperlink: lookupUrl,
          tooltip: `Look up ${participant.fullName} (${participant.id})`,
        },
      });
    }
  });

  return workbook.xlsx.writeBuffer();
}

export function triggerExcelDownload(buffer, filename) {
  const blob = new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const downloadUrl = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = downloadUrl;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(downloadUrl), 1000);
}
