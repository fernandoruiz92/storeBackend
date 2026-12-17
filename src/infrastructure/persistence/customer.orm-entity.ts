import { Column, Entity, PrimaryColumn } from 'typeorm';

@Entity('customers')
export class CustomerOrmEntity {
  @PrimaryColumn('uuid')
  id!: string;

  @Column({ name: 'full_name', type: 'varchar', length: 150 })
  fullName!: string;

  @Column({ type: 'varchar', length: 150, unique: true })
  email!: string;

  @Column({ name: 'phone_number', type: 'varchar', length: 20 })
  phoneNumber!: string;

  @Column({
    name: 'legal_id_type',
    type: 'varchar',
    length: 10,
    nullable: true,
  })
  legalIdType!: string | null;

  @Column({ name: 'legal_id', type: 'varchar', length: 30, nullable: true })
  legalId!: string | null;
}
