-- Attendance: one row per shift (check-in and check-out).
--
-- An open shift is a row whose check_out_at is NULL. No BEGIN/COMMIT here: db/migrate.sh wraps
-- each file in one transaction. member_app gets row access through the default privileges set
-- in db/init/, so no GRANT is needed.


CREATE TABLE attendance (
    id integer generated  always as identity,
    user_id integer not null,
    check_in_at timestamptz not null default now(),
    check_out_at timestamptz,

    constraint attendance_pkey primary key (id),

    constraint attendance_user_id_fkey foreign key (user_id) references users (id) on delete cascade,

    constraint attendance_check_out_at_after_check_in check (check_out_at > check_in_at)
);

create index attendance_check_in_at_idx on attendance (check_in_at); 

