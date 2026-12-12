create table notifications if not exists (
    id int primary key auto_increment,
    message text not null,
    channel enum('email', 'sms') not null,
    status enum('pending', 'sent', 'failed') not null,
    scheduled_time timestamp,
    created_at timestamp default current_timestamp,
    updated_at timestamp default current_timestamp on update current_timestamp

    
);

create table delivery if not exists (
    id int primary key auto_increment,
    notification_id int not null,
    channel enum('email', 'sms') not null,
    status enum('delivered', 'failed') not null,
    delivered_at timestamp,
    created_at timestamp default current_timestamp,
    foreign key (notification_id) references notifications(id)
    tries int default 0
);