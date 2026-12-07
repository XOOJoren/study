package store

import (
	"context"

	"github.com/XOO-IST/onboarding-exercise/backend/internal/model"
)

// CheckIn records that the member checked in now. The database fills in check_in_at,
func (db *DB) CheckIn(ctx context.Context, userID int64) (model.Attendance, error) {
	var a model.Attendance
	err := db.pool.QueryRow(ctx, `INSERT INTO attendance (user_id) VALUES ($1) 
RETURNING id, check_in_at`, userID). // "This queries the database to insert the records of the user that has checked in"
		Scan(&a.ID, &a.CheckInAt)
	return a, err
}

// ListAttendance returns every check-in, newest first, with the member's name.
func (db *DB) ListAttendance(ctx context.Context) ([]model.Attendance, error) {
	rows, err := db.pool.Query(ctx, `SELECT a.id, u.display_name, a.check_in_at, a.check_out_at 
	FROM attendance a 
	JOIN users u on u.id = a.user_id
	ORDER BY a.check_in_at DESC, a.id DESC`)

	if err != nil {
		return nil, err
	}
	defer rows.Close()
	list := []model.Attendance{}
	for rows.Next() {
		var a model.Attendance
		if err := rows.Scan(&a.ID, &a.DisplayName, &a.CheckInAt, &a.CheckOutAt); err != nil {
			return nil, err
		}
		list = append(list, a)
	}
	return list, rows.Err() // returns false when both rows run out or something gone wrong half way
}
