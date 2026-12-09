-- Reference departments and wards for Benjamin Mkapa Hospital, based on the sample ward
-- management reports ("Taarifa ya usimamizi wa wodi"). Thresholds and bed capacities are
-- starting values: confirm and adjust them in Settings.

insert into public.departments (code, name, category, long_stay_threshold_days, expected_reports_per_day, aliases) values
  ('EMD',   'Emergency Medicine Department', 'emergency',     2,  1, '{EMD,Emergency,"Emergency Department","Idara ya Magonjwa ya Dharura",Dharura}'),
  ('ICU',   'Intensive Care Unit',            'critical_care', 14, 1, '{ICU,"Intensive Care"}'),
  ('CCU',   'Coronary Care Unit',             'critical_care', 7,  1, '{CCU,"Coronary Care"}'),
  ('NCU',   'Neonatal Care Unit',             'paediatric',    14, 1, '{NCU,NICU,"Neonatal Unit","Neonatal Care","Neonatal Care Unit"}'),
  ('THR',   'Theatre',                        'theatre',       null, 1, '{Theatre,OT,"Operating Theatre",Theater,"Chumba cha Upasuaji"}'),
  ('SURG',  'Surgical Wards',                 'surgical',      7,  1, '{Surgical,GS,"General Surgery","Surgical Ward","Surgical Wodi","Wodi ya Upasuaji",Urology,"Orthopaedic & Neuro","Ortho & Neuro"}'),
  ('MED',   'Medical Wards',                  'medical',       7,  1, '{Medical,"Medical Ward","Magonjwa ya Ndani","Internal Medicine",FMW,MMW}'),
  ('HEM',   'Haematology & BMT',              'medical',       14, 1, '{Hematology,Haematology,"Magonjwa ya Damu",BMT,"Upandikizaji Uloto"}'),
  ('VIP',   'VIP Wards',                      'private',       7,  1, '{VIP,"VIP 1","VIP 01","VIP 2","VIP 02"}'),
  ('PRIV',  'Private Ward',                   'private',       7,  1, '{Private,"Private Ward"}'),
  ('OBS',   'Obstetrics and Gynaecology',     'obstetrics',    7,  1, '{OBS,OBGYN,GYN,"Wodi ya Kina Mama Wajawazito","Labour Ward",Maternity,Postnatal,Antenatal}'),
  ('PAED',  'Paediatric Ward',                'paediatric',    7,  1, '{Paediatric,Paeds,Pediatric,"Wodi ya Watoto"}'),
  ('ENG',   'Engineering and Maintenance',    'support_service', null, 0, '{Engineering,Engineer,Injinia,Maintenance,Ufundi,"Idara ya Ufundi",Mafundi}'),
  ('BME',   'Biomedical Engineering',         'support_service', null, 0, '{Biomedical,"Biomedical Engineering",BME}'),
  ('ICT',   'ICT',                            'support_service', null, 0, '{ICT,IT,TEHAMA,Tehama,HIS,Mfumo,"Hospital Information System"}'),
  ('PMU',   'Procurement (PMU)',              'administration',  null, 0, '{PMU,Manunuzi,"Ofisi ya Manunuzi",Procurement,Mzabuni}'),
  ('SW',    'Social Welfare',                 'support_service', null, 0, '{"Social Welfare","Ustawi wa Jamii",Social}'),
  ('LAB',   'Laboratory',                     'clinical_support', null, 0, '{Lab,Laboratory,Maabara}'),
  ('RAD',   'Radiology',                      'clinical_support', null, 0, '{Radiology,X-ray,Imaging,CT,MRI,ECHO}'),
  ('PHARM', 'Pharmacy',                       'clinical_support', null, 0, '{Pharmacy,Famasia,Dawa}'),
  ('NURS',  'Nursing Services Directorate',   'administration',  null, 0, '{DNS,"Nursing Services","Director of Nursing"}')
on conflict (code) do nothing;

-- roster = position on the official daily-report roll-call (the 17 wards/units expected to report every day)
insert into public.wards (department_id, code, name, bed_capacity, aliases, expects_daily_report, roster_order)
select d.id, w.code, w.name, w.beds, w.aliases, w.roster is not null, w.roster
from (values
  ('SURG', 'ORTHO',    'Orthopaedic & Neuro Ward',    null::int, '{"OT&Neuro","OT & Neuro","OT and Neuro","Orthopaedic & Neuro","Ortho & Neuro",Orthopaedic,Neuro}'::text[], 1),
  ('SURG', 'GS',       'General Surgical Ward',       null, '{GS,"General Surgery","General Surgical","Surgical Ward","Surgical Wodi"}', 2),
  ('SURG', 'URO',      'Urology Ward',                null, '{Urology,"Urology ward","Wodi Urology"}', 3),
  ('HEM',  'BMT',      'BMT Ward',                    null, '{BMT,"BMT ward","Kitengo cha Upandikizaji Uloto",Hematology,Haematology}', 4),
  ('MED',  'MMW',      'Male Medical Ward',           null, '{MMW,"Male Medical Ward","Wodi ya Wanaume Magonjwa ya Ndani",Nephrology,Cardiology,HDU,"Internal I","Internal II",IF}', 5),
  ('MED',  'FMW',      'Female Medical Ward',         null, '{FMW,"Female Medical Ward","Wodi ya Wanawake Magonjwa ya Ndani"}', 6),
  ('PAED', 'PAED',     'Paediatric Ward',             null, '{"Wodi ya Watoto",Paediatric,Pediatric,Pediatrick,Paeds,"Paediatric ward","Pediatric ward"}', 7),
  ('OBS',  'LABOUR',   'Labour Ward',                 null, '{"Labour ward","Labor ward","Labour",Leba,"Wodi ya Leba"}', 8),
  ('NCU',  'NCU',      'NICU (Neonatal Care Unit)',   null, '{NICU,NCU,"Neonatal Unit","Neonatal Care Unit"}', 9),
  ('OBS',  'GYN',      'Gynaecology Ward',            null, '{GYN,Gynae,Gyn,Gynaecology,Gynecology,"Gyn ward"}', 10),
  ('VIP',  'VIP2',     'VIP 2',                       null, '{"VIP 2","VIP 02","VIP2","VIP II"}', 11),
  ('VIP',  'VIP1',     'VIP 1',                       null, '{"VIP 1","VIP 01","VIP1","VIP I"}', 12),
  ('PRIV', 'PRIV',     'Private Ward',                null, '{Private,"Private Ward"}', 13),
  ('CCU',  'CCU',      'CCU',                         null, '{CCU,"Coronary Care Unit"}', 14),
  ('ICU',  'ICU',      'ICU',                         null, '{ICU}', 15),
  ('THR',  'THR-MAIN', 'Theatre',                     null, '{Theatre,Theater,OT}', 16),
  ('EMD',  'EMD',      'EMD',                         null, '{EMD}', 17),
  ('OBS',  'OBS',      'Obstetrics Ward',             null, '{OBS,"Wodi ya Kina Mama Wajawazito"}', null)
) as w(dept_code, code, name, beds, aliases, roster)
join public.departments d on d.code = w.dept_code
on conflict (code) do nothing;
